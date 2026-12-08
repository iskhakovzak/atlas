import {database,HttpError} from './server.ts';
import {
  canonicalCatalogUrl,catalogAvailabilityReportSchema,catalogDraftSchema,catalogMaxEntries,customerLinkDraft,
  type CatalogAvailabilityReport,type CatalogDocument,type CatalogEntry,
} from './catalog-editor.ts';
import type {Product} from './domain.ts';
import type {Extracted} from '../importer/extract.ts';

/**
 * Customer signals about the catalog (8 December 2026, migration 0028): link drafts from customer carts and customer
 * stock answers. They used to live in the shared catalog document, so every new cart link and every answer rewrote the
 * whole catalog and took one of its 2000 places. Each table now keeps 30 days and at most 5000 rows of its own.
 */
export const customerSignalRetentionMs=30*24*60*60*1000;
export const customerSignalMaxRows=5000;
/** The operator's catalog lists the newest customer links; older ones stay in the table until they expire. */
export const customerLinkViewLimit=500;
/** Open answers travel with the catalog document for the editor functions (catalogDocumentSchema allows 300). */
export const openReportLimit=300;
export const customerLinkIdPrefix='customer-';

type Db=ReturnType<typeof database>;
type LinkRow={id:string;source_url:string;draft:string;created_at:number};
type ReportRow={id:string;product_id:string;source_url:string;answer:string;variant:string|null;reporter_id:string;created_at:number;resolved_at:number|null};

const missingTable=(error:unknown)=>/no such table/i.test(String((error as Error)?.message??error));
function canonicalOrRaw(url:string){try{return canonicalCatalogUrl(url)}catch{return url}}

/** Expired rows go first, then anything past the cap, oldest first. Run with every insert. */
function pruneStatements(db:Db,table:'market_catalog_customer_links'|'market_catalog_availability_reports',column:'updated_at'|'created_at',now:number){
  return [
    db.prepare(`DELETE FROM ${table} WHERE ${column}<?`).bind(now-customerSignalRetentionMs),
    db.prepare(`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} ORDER BY ${column} DESC,id DESC LIMIT -1 OFFSET ?)`).bind(customerSignalMaxRows),
  ];
}

/** Every catalog source address, for skipping customer links the catalog already has. */
export function catalogSourceUrls(document:Readonly<CatalogDocument>){
  return new Set(document.entries.map(entry=>canonicalOrRaw(entry.draft.sourceUrl)));
}

/**
 * Keep a verified customer link as an operator-reviewable draft. A link the catalog already has is skipped; a link
 * asked for again keeps its id and gets the newer store snapshot and another 30 days.
 */
export async function saveCustomerLink(product:Product,source:Extracted,known:ReadonlySet<string>,now=Date.now()){
  if(!product.sourceUrl)return {added:false as const};
  const sourceUrl=canonicalCatalogUrl(product.sourceUrl);
  if(known.has(sourceUrl))return {added:false as const};
  const draft=customerLinkDraft({...product,sourceUrl},source,now),db=database();
  const [saved]=await db.batch([
    db.prepare('INSERT INTO market_catalog_customer_links (id,source_url,draft,created_at,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(source_url) DO UPDATE SET draft=excluded.draft,updated_at=excluded.updated_at RETURNING id')
      .bind(customerLinkIdPrefix+crypto.randomUUID(),sourceUrl,JSON.stringify(draft),now,now),
    ...pruneStatements(db,'market_catalog_customer_links','updated_at',now),
  ]);
  const id=(saved?.results as {id?:string}[]|undefined)?.[0]?.id;
  return {added:true as const,id};
}

/** Customer link drafts moved out of the catalog document keep their ids; a link already in the table wins. */
export async function storeCustomerLinks(entries:CatalogEntry[],now=Date.now(),db=database()){
  const statements=entries.map(entry=>db.prepare('INSERT OR IGNORE INTO market_catalog_customer_links (id,source_url,draft,created_at,updated_at) VALUES (?,?,?,?,?)')
    .bind(entry.id,canonicalOrRaw(entry.draft.sourceUrl),JSON.stringify(entry.draft),entry.createdAt??now,now));
  for(let start=0;start<statements.length;start+=50)await db.batch(statements.slice(start,start+50));
}

function linkEntry(row:LinkRow,draft:CatalogEntry['draft']):CatalogEntry{
  return {id:row.id,draft,createdAt:row.created_at,origin:'customer-link',queueState:'queued'};
}

/** The newest customer links for the operator's catalog, without links the catalog already has. */
export async function customerLinkEntries(document:Readonly<CatalogDocument>,db=database()):Promise<CatalogEntry[]>{
  let rows:LinkRow[];
  try{rows=(await db.prepare('SELECT id,source_url,draft,created_at FROM market_catalog_customer_links ORDER BY updated_at DESC,id DESC LIMIT ?').bind(customerLinkViewLimit).all<LinkRow>()).results??[]}
  catch(error){if(missingTable(error))return [];throw error}
  const ids=new Set(document.entries.map(entry=>entry.id)),urls=catalogSourceUrls(document);
  return rows.flatMap(row=>{
    if(ids.has(row.id)||urls.has(row.source_url))return [];
    try{return [linkEntry(row,JSON.parse(row.draft))]}catch{return []}
  });
}

/**
 * Bring the customer links an operator command names into the catalog document, so the ordinary editor rules apply to
 * them (edit, publish, confirm, hide, recheck). Returns the ids taken; forget them once the catalog write succeeds.
 */
export async function promoteCustomerLinks(document:CatalogDocument,ids:Iterable<string>,db=database()){
  const present=new Set(document.entries.map(entry=>entry.id));
  const wanted=[...new Set(ids)].filter(id=>id.startsWith(customerLinkIdPrefix)&&!present.has(id));
  if(!wanted.length)return [];
  const rows:LinkRow[]=[];
  for(let start=0;start<wanted.length;start+=80){
    const group=wanted.slice(start,start+80);
    const result=await db.prepare(`SELECT id,source_url,draft,created_at FROM market_catalog_customer_links WHERE id IN (${group.map(()=>'?').join(',')})`).bind(...group).all<LinkRow>();
    rows.push(...(result.results??[]));
  }
  const urls=catalogSourceUrls(document);
  const taken=rows.filter(row=>!urls.has(row.source_url));
  if(document.entries.length+taken.length>catalogMaxEntries)throw new HttpError(413,`В каталоге уже ${catalogMaxEntries} товаров.`);
  for(const row of taken)document.entries.push(linkEntry(row,catalogDraftSchema.parse(JSON.parse(row.draft))));
  // A link whose page the catalog meanwhile got is a duplicate: drop it with the taken ones.
  return rows.map(row=>row.id);
}

export async function forgetCustomerLinks(ids:string[],db=database()){
  for(let start=0;start<ids.length;start+=80){
    const group=ids.slice(start,start+80);
    if(group.length)await db.prepare(`DELETE FROM market_catalog_customer_links WHERE id IN (${group.map(()=>'?').join(',')})`).bind(...group).run();
  }
}

/** A customer's answer replaces their earlier open answer about the same card. */
export async function saveAvailabilityReport(report:CatalogAvailabilityReport,now=Date.now()){
  const db=database();
  await db.batch([
    db.prepare('DELETE FROM market_catalog_availability_reports WHERE product_id=? AND reporter_id=? AND resolved_at IS NULL').bind(report.productId,report.reporterId),
    db.prepare('INSERT INTO market_catalog_availability_reports (id,product_id,source_url,answer,variant,reporter_id,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(report.id,report.productId,report.sourceUrl,report.answer,report.variant??null,report.reporterId,report.createdAt),
    ...pruneStatements(db,'market_catalog_availability_reports','created_at',now),
  ]);
}

function reportFromRow(row:ReportRow){
  const parsed=catalogAvailabilityReportSchema.safeParse({
    id:row.id,productId:row.product_id,sourceUrl:row.source_url,answer:row.answer,...(row.variant?{variant:row.variant}:{}),
    reporterId:row.reporter_id,createdAt:row.created_at,...(row.resolved_at===null?{}:{resolvedAt:row.resolved_at}),
  });
  return parsed.success?[parsed.data]:[];
}

/** The newest open answers; none before migration 0028. */
export async function openAvailabilityReports(db=database()):Promise<CatalogAvailabilityReport[]>{
  try{
    const rows=await db.prepare('SELECT id,product_id,source_url,answer,variant,reporter_id,created_at,resolved_at FROM market_catalog_availability_reports WHERE resolved_at IS NULL ORDER BY created_at DESC,id DESC LIMIT ?').bind(openReportLimit).all<ReportRow>();
    return (rows.results??[]).flatMap(reportFromRow);
  }catch(error){if(missingTable(error))return [];throw error}
}

/** Answers that were still kept in the catalog document: copied as they are (an answer already copied stays). */
export async function storeAvailabilityReports(reports:readonly CatalogAvailabilityReport[],db=database()){
  const statements=reports.map(report=>db.prepare('INSERT OR IGNORE INTO market_catalog_availability_reports (id,product_id,source_url,answer,variant,reporter_id,created_at,resolved_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(report.id,report.productId,report.sourceUrl,report.answer,report.variant??null,report.reporterId,report.createdAt,report.resolvedAt??null));
  for(let start=0;start<statements.length;start+=50)await db.batch(statements.slice(start,start+50));
}

/** Answers the editor functions resolved (a check, a confirmation, a hide) are closed in the table. */
export async function resolveStoredReports(reports:readonly CatalogAvailabilityReport[],db=database()){
  const statements=reports.filter(report=>report.resolvedAt!==undefined)
    .map(report=>db.prepare('UPDATE market_catalog_availability_reports SET resolved_at=? WHERE id=? AND resolved_at IS NULL').bind(report.resolvedAt!,report.id));
  for(let start=0;start<statements.length;start+=50)await db.batch(statements.slice(start,start+50));
}
