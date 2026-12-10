import {database,deferBackground,HttpError} from './server';
import {catalogDocumentSchema,initialCatalog,synchronizeBundledCatalog,type CatalogAvailabilityReport,type CatalogDocument,catalogEntryNeedsFacets,planCatalogFacetBackfill,applyCatalogFacetBackfill,isWaitingCustomerLink,withAvailabilityReports,withCustomerReportReasons} from './catalog-editor';
import type {Product} from './domain';
import type {Extracted} from '../importer/extract';
import {prepareCatalogStorage,decodeCatalogStorage,catalogStorageChunkKeys,CatalogCapacityError} from './catalog-storage';
import {catalogSourceUrls,customerLinkEntries,openAvailabilityReports,resolveStoredReports,saveCustomerLink,storeAvailabilityReports,storeCustomerLinks} from './catalog-signals-server';
import {catalogCheckNeedsWrite,withCatalogChecks,type CatalogCheck} from './catalog-checks';
import {readCatalogChecks,saveCatalogChecks} from './catalog-checks-server';

// A catalog generation is immutable. Share the parsed snapshot for public reads and clone it for writers.
type StoredCatalog={db:ReturnType<typeof database>;head:string;document:CatalogDocument;synchronized:boolean};
let lastRead:StoredCatalog|undefined;
async function storedCatalog(value:string,db:ReturnType<typeof database>){
  if(lastRead?.db===db&&lastRead.head===value)return lastRead;
  const document=await readCatalogChunks(value,db);
  const loaded={db,head:value,document,synchronized:false};
  lastRead=loaded;
  return loaded;
}
export async function readStoredCatalogDocument(value:string,db=database()){
  return structuredClone((await storedCatalog(value,db)).document);
}
async function readCatalogChunks(value:string,db:ReturnType<typeof database>){
  const keys=catalogStorageChunkKeys(value),chunks=new Map<string,string>();
  // D1 limits both bind parameters and Worker subrequests. Fetch a bounded set of immutable rows per RPC,
  // then let the decoder parse one logical chunk at a time from the cache.
  for(let start=0;start<keys.length;start+=80){
    const group=keys.slice(start,start+80),placeholders=group.map(()=>'?').join(',');
    const rows=await db.prepare(`SELECT key,value FROM market_settings WHERE key IN (${placeholders})`).bind(...group).all<{key:string;value:string}>();
    for(const row of rows.results??[])chunks.set(row.key,row.value);
  }
  return catalogDocumentSchema.parse(await decodeCatalogStorage(value,async key=>{const chunk=chunks.get(key);chunks.delete(key);return chunk}));
}
/** Immutable generations make staging invisible until the head CAS succeeds. Old generations live a day for readers. */
async function writeCatalog(next:CatalogDocument,previous:string|null,user:{userId:string;email:string},action?:string,details?:Record<string,unknown>){
  let prepared:Awaited<ReturnType<typeof prepareCatalogStorage>>;
  try{prepared=await prepareCatalogStorage(catalogDocumentSchema.parse(next));}
  catch(error){if(error instanceof CatalogCapacityError)throw new HttpError(413,error.message);throw error;}
  const now=Date.now(),db=database();
  for(let start=0;start<prepared.chunks.length;start+=80){
    await db.batch(prepared.chunks.slice(start,start+80).map(chunk=>db.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)').bind(chunk.key,chunk.value,now,user.userId)));
  }
  const head=db.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('catalog',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE market_settings.value=?").bind(prepared.value,now,user.userId,previous??'');
  const statements=[head];
  if(action)statements.push(db.prepare("INSERT INTO market_audit_events (id,actor_id,actor_email,action,entity_type,entity_id,details,created_at) SELECT ?,?,?,?,'catalog',NULL,?,? WHERE changes()=1").bind(crypto.randomUUID(),user.userId,user.email,action,JSON.stringify({revision:next.revision,...details}),now));
  const previousChunks=previous?catalogStorageChunkKeys(previous):[];
  if(previousChunks.length){
    const generation=previousChunks[0].slice(0,previousChunks[0].lastIndexOf('.')+1);
    // Retirement, not creation, starts the grace period. This happens atomically with the successful head swap.
    statements.push(db.prepare('UPDATE market_settings SET updated_at=? WHERE key GLOB ? AND changes()=1').bind(now,generation+'*'));
  }
  const results=await db.batch(statements);
  if(!results[0].meta.changes){
    // Only this losing writer's unreferenced generation is removed; published generations are immutable.
    for(let start=0;start<prepared.chunks.length;start+=80)await db.batch(prepared.chunks.slice(start,start+80).map(chunk=>db.prepare('DELETE FROM market_settings WHERE key=?').bind(chunk.key)));
    return {changed:false,value:prepared.value};
  }
  await pruneRetiredCatalogChunks(now,200);
  return {changed:true,value:prepared.value};
}

async function checkRecords(){
  try{return await readCatalogChecks()}
  catch(error){console.error('Catalog check records read failed',error);return new Map<string,CatalogCheck>()}
}

/** The stored snapshot, and a writer's copy with the newer check records and the open customer answers laid over it. */
export async function readCatalogForChecks(options?:{backfill?:boolean}){
  const [{raw,document},open,checks]=await Promise.all([readCatalogSnapshot(options),openAvailabilityReports(),checkRecords()]);
  return {raw,stored:document,document:withAvailabilityReports(withCatalogChecks(structuredClone(document),checks),open)};
}

/**
 * The catalog for a writer: an independent copy with the newer store check records (stored apart since 8 December
 * 2026, lib/market/catalog-checks.ts) and the open customer stock answers (they travel in `availabilityReports` for the
 * editor functions; persistCatalog stores them back). A write of this copy carries the check records into the catalog.
 * `backfill` only from read-only paths: a background facet write would make a concurrent editor's CAS fail.
 */
export async function readCatalog(options?:{backfill?:boolean}):Promise<{raw:string|null;document:CatalogDocument}>{
  const {raw,document}=await readCatalogForChecks(options);
  return {raw,document};
}

/** The writer's copy as the operator sees it: open "unavailable" answers flag their cards for review. */
export async function readOperatorCatalog(){
  const {raw,document}=await readCatalog();
  return {raw,document:withCustomerReportReasons(document)};
}

/** The operator's catalog: flagged cards, then the newest customer links waiting in their own table. */
export async function operatorCatalogView(document:CatalogDocument):Promise<CatalogDocument>{
  const view=withCustomerReportReasons(document);
  let links:Awaited<ReturnType<typeof customerLinkEntries>>=[];
  try{links=await customerLinkEntries(view)}catch(error){console.error('Customer catalog links read failed',error)}
  return links.length?{...view,entries:[...view.entries,...links]}:view;
}

/** GET for the operator: the shared snapshot is not cloned; only cards with newer check records or flags are copied. */
export async function readOperatorCatalogView(){
  const [{document},open,checks]=await Promise.all([readCatalogSnapshot(),openAvailabilityReports(),checkRecords()]);
  return operatorCatalogView(withAvailabilityReports(withCatalogChecks(document,checks),open));
}

/** Internal snapshot for public projections. Callers that edit a catalog need readCatalog instead. */
export async function readCatalogSnapshot(options?:{backfill?:boolean}):Promise<{raw:string|null;document:Readonly<CatalogDocument>}>{
  const result=await readCatalogOnce();
  if(options?.backfill)scheduleCatalogFacetBackfill(result.document);
  return result;
}
async function readCatalogOnce(){
  const db=database();
  for(let attempt=0;attempt<2;attempt++){
    const row=await db.prepare("SELECT value FROM market_settings WHERE key='catalog'").first<{value:string}>();
    const stored=row?await storedCatalog(row.value,db):undefined;
    const current=stored?.document??initialCatalog();
    if(stored&&(stored.synchronized||current.bundledSyncDisabled))return {raw:stored.head,document:current};
    const synced=synchronizeBundledCatalog(current);
    if(stored&&!synced.added&&!synced.updated){
      stored.synchronized=true;
      return {raw:stored.head,document:current};
    }
    const result=await writeCatalog(synced.document,row?.value??null,{userId:'atlas.catalog.sync',email:''});
    if(result.changed){
      lastRead={db,head:result.value,document:synced.document,synchronized:true};
      return {raw:result.value,document:synced.document};
    }
  }
  const row=await db.prepare("SELECT value FROM market_settings WHERE key='catalog'").first<{value:string}>();
  if(!row)return {raw:null,document:initialCatalog()};
  return {raw:row.value,document:(await storedCatalog(row.value,db)).document};
}
// ---------- Facet backfill ----------
// Cards published before filter facets existed (or derived by an older rule set) get them in the background, a bounded
// batch per run: one run at a time (D1 lease), at most one look per isolate a minute, the same CAS write as the editor.
const facetBackfillActor={userId:'system:catalog-facets',email:'system@atlas.invalid'};
const facetBackfillLease='atlas:catalog-facets:lease';
let facetBackfillLookedAt=0;
function scheduleCatalogFacetBackfill(document:CatalogDocument,now=Date.now()){
  if(now-facetBackfillLookedAt<60_000)return;
  facetBackfillLookedAt=now;
  if(!document.entries.some(catalogEntryNeedsFacets))return;
  try{deferBackground(backfillCatalogFacets(),'Catalog facet backfill failed')}catch{/* no request context (tests, scripts) */}
}
const facetBackfillLeaseMs=300_000,facetBackfillNetworkMs=150_000;
export async function backfillCatalogFacets(now=Date.now()){
  const db=database(),token=1+Math.floor(Math.random()*2_000_000_000);
  // The token makes the release delete only this run's lease, never one a later run took after this one expired.
  const lease=await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires_at=excluded.expires_at WHERE market_rate_limits.expires_at<? RETURNING key').bind(facetBackfillLease,token,now+facetBackfillLeaseMs,now).first<{key:string}>();
  if(!lease)return {changed:0,read:0};
  try{
    const {document}=await readCatalogOnce(),plan=planCatalogFacetBackfill(document);
    if(!plan.offline.length&&!plan.network.length)return {changed:0,read:0};
    // Cards whose stored data says too little are read again from the store (eBay item specifics), two at a time.
    const store=new Map<string,{aspects?:{name:string;value:string}[];categoryPath?:string;category?:string}>();
    if(plan.network.length){
      const [{fetchProduct},{catalogMerchantRequest}]=await Promise.all([import('../importer/fetch'),import('../importer/worker-fetch')]);
      const queue=[...plan.network],deadline=Date.now()+facetBackfillNetworkMs;
      await Promise.all([0,1].map(async()=>{for(let id=queue.shift();id&&Date.now()<deadline;id=queue.shift()){
        const url=document.entries.find(entry=>entry.id===id)?.draft.sourceUrl;if(!url)continue;
        try{const data=await fetchProduct(url,catalogMerchantRequest);store.set(id,{aspects:data.aspects,categoryPath:data.categoryPath,category:data.category})}
        catch(error){console.warn('[catalog-facets] store read failed '+JSON.stringify({id,reason:(error as Error)?.name??'error'}))}
      }}));
    }
    for(let attempt=0;attempt<3;attempt++){
      const latest=await readCatalog();
      const changed=applyCatalogFacetBackfill(latest.document,[...plan.offline,...plan.network],store);
      if(!changed)return {changed:0,read:store.size};
      try{await persistCatalog(latest.document,latest.raw,facetBackfillActor,'catalog.facets.backfill',{changed,read:store.size});return {changed,read:store.size}}
      catch(error){if(!(error instanceof HttpError)||error.status!==409||attempt===2)throw error}
    }
    return {changed:0,read:store.size};
  }finally{
    try{await db.prepare('DELETE FROM market_rate_limits WHERE key=? AND count=?').bind(facetBackfillLease,token).run()}catch{}
  }
}

/**
 * The CAS write of an edited catalog. Customer stock answers are not part of the stored document: answers an older
 * document still kept are copied to their table first (an answer copied twice stays once), and answers the edit
 * resolved are closed after the write succeeds. If the table cannot be written, the answers stay in the document.
 */
/**
 * Retired catalog generations (each write publishes a new set of chunk rows and retires the previous one): rows older
 * than a day that the current head does not reference. A reader holding the previous head has that day to finish.
 * Every write removes some; the hourly refresh removes the backlog (14 673 rows, 418 MB on 10 December 2026, when each
 * scheduled check still rewrote the catalog and a write removed at most 50).
 */
export async function pruneRetiredCatalogChunks(now=Date.now(),limit=200):Promise<number>{
  try{
    const result=await database().prepare(`DELETE FROM market_settings WHERE key IN (
      SELECT old.key FROM market_settings old WHERE old.key GLOB 'catalog.chunk.[0-9a-f]*.[0-9]*' AND old.updated_at<?
      AND NOT EXISTS (SELECT 1 FROM json_each((SELECT CASE WHEN json_valid(value) THEN value ELSE '{"chunks":[]}' END FROM market_settings WHERE key='catalog'),'$.chunks') active WHERE active.value=old.key) LIMIT ?
    )`).bind(now-24*60*60*1000,limit).run();
    return result.meta.changes??0;
  }catch(error){console.error('Catalog retired chunk cleanup failed',error);return 0}
}

export async function persistCatalog(next:CatalogDocument,previous:string|null,user:{userId:string;email:string},action:string,details?:Record<string,unknown>){
  const reports=next.availabilityReports??[];
  let kept:readonly CatalogAvailabilityReport[]=[];
  if(previous)try{kept=(await storedCatalog(previous,database())).document.availabilityReports??[]}catch{/* an unreadable head fails the CAS below */}
  let separate=true;
  if(kept.length){
    const latest=new Map(reports.map(report=>[report.id,report]));
    try{await storeAvailabilityReports(kept.map(report=>latest.get(report.id)??report))}
    catch(error){separate=false;console.error('Catalog stock answers copy failed',error)}
  }
  const document=separate?{...next,availabilityReports:undefined}:next;
  const result=await writeCatalog(document,previous,user,action,details);
  if(!result.changed)throw new HttpError(409,'Каталог изменён в другой вкладке. Обновите список и повторите действие.');
  if(separate&&reports.some(report=>report.resolvedAt!==undefined)){
    try{await resolveStoredReports(reports)}catch(error){console.error('Catalog stock answers resolution failed',error)}
  }
}

/**
 * Preserve a successful customer link import as an operator-reviewable draft, in its own table (migration 0029):
 * the catalog document is not rewritten and its 2000 places stay for the operator's cards. This is a narrow
 * server-side side effect of cart-add: it never publishes a card and only takes the verified source snapshot
 * produced by the authenticated action route. A page the catalog already has is skipped.
 */
export async function addCustomerLinkDraft(product:Product,source:Extracted,now=Date.now()){
  const {document}=await readCatalogSnapshot();
  return saveCustomerLink(product,source,catalogSourceUrls(document),now);
}

/**
 * Save a run of store checks read with readCatalogForChecks. When no checked card changed and no public date is due,
 * only their check records are written; otherwise the catalog is (CAS, 409 on a lost race), carrying every newer
 * record. A failed record write falls back to the catalog write.
 */
export async function saveCatalogCheckRun(latest:{raw:string|null;stored:Readonly<CatalogDocument>},document:CatalogDocument,checkedIds:string[],user:{userId:string;email:string},action:string,details?:Record<string,unknown>,now=Date.now()){
  if(!catalogCheckNeedsWrite(latest.stored,document,checkedIds,now)){
    try{
      await saveCatalogChecks(document,checkedIds);
      const reports=document.availabilityReports??[];
      if(reports.some(report=>report.resolvedAt!==undefined)){
        try{await resolveStoredReports(reports)}catch(error){console.error('Catalog stock answers resolution failed',error)}
      }
      return 'checks' as const;
    }catch(error){console.error('Catalog check records write failed',error)}
  }
  await persistCatalog(document,latest.raw,user,action,details);
  return 'catalog' as const;
}

const signalsActor={userId:'system:catalog-signals',email:'system@atlas.invalid'};
/**
 * Once after 8 December 2026: customer link drafts nobody acted on and stored stock answers leave the catalog document
 * for their tables (persistCatalog copies the answers). Cheap when there is nothing left to move; a lost CAS retries
 * on the next scheduled run. Drafts the operator edited, published or hid stay in the catalog.
 */
export async function moveCustomerSignalsOutOfCatalog(now=Date.now()){
  const snapshot=(await readCatalogSnapshot()).document;
  if(!snapshot.entries.some(isWaitingCustomerLink)&&!snapshot.availabilityReports?.length)return {links:0,reports:0};
  const {document,raw}=await readCatalog();
  const links=document.entries.filter(isWaitingCustomerLink),reports=snapshot.availabilityReports?.length??0;
  await storeCustomerLinks(links,now);
  const moved=new Set(links.map(entry=>entry.id));
  document.entries=document.entries.filter(entry=>!moved.has(entry.id));
  document.revision++;
  await persistCatalog(document,raw,signalsActor,'catalog.customer-signals.move',{links:links.length,reports});
  return {links:links.length,reports};
}
