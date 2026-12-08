import {fetchProduct,type MerchantFetch} from '../importer/fetch.ts';
import {isConfirmedEbaySoldOut} from '../importer/ebay.ts';
import {
  applyScheduledCatalogRefresh,
  catalogEntriesForLiveSource,
  dueCatalogEntries,
  importDraft,
  isWatchedCatalogEntry,
  markCatalogRefreshFailed,
  type CatalogDocument,
  type ScheduledRefreshOutcome,
} from './catalog-editor.ts';
import {readCatalog,readCatalogForChecks,saveCatalogCheckRun,moveCustomerSignalsOutOfCatalog} from './catalog-server.ts';
import {pruneCatalogChecks} from './catalog-checks-server.ts';
import {database,HttpError,pricing} from './server.ts';
import {tariff} from './domain.ts';

const refreshActor={userId:'system:catalog-refresh',email:'system@atlas.invalid'};
const maxParallelFetches=2;

type SourceObservation={data?:Awaited<ReturnType<typeof fetchProduct>>;error?:unknown};
type SourceCheck=SourceObservation&{id:string;sourceUrl:string};
export type CatalogRefreshResult={
  selected:number;checked:number;available:number;soldOut:number;unknown:number;failed:number;skipped:number;
};

function blankResult(selected=0):CatalogRefreshResult{
  return {selected,checked:0,available:0,soldOut:0,unknown:0,failed:0,skipped:0};
}

export async function acquireCatalogRefreshLease(){
  const now=Date.now(),expiresAt=now+120000,db=database(),key='atlas:catalog-refresh:lease';
  await db.prepare('DELETE FROM market_rate_limits WHERE expires_at < ?').bind(now).run();
  const lease=await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO NOTHING RETURNING key').bind(key,expiresAt).first<{key:string}>();
  if(!lease)throw new HttpError(409,'err_102');
  return async()=>{await db.prepare('DELETE FROM market_rate_limits WHERE key=? AND expires_at=?').bind(key,expiresAt).run()};
}

async function mapWithConcurrency<T,R>(items:T[],limit:number,task:(item:T)=>Promise<R>){
  const results=new Array<R>(items.length);let cursor=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(cursor<items.length){
      const index=cursor++;
      results[index]=await task(items[index]!);
    }
  }));
  return results;
}

function applyResult(document:CatalogDocument,result:SourceCheck,now:number,rates=tariff.rates){
  if(result.error!==undefined)return markCatalogRefreshFailed(document,result.id,result.error,now);
  const entry=document.entries.find(item=>item.id===result.id);
  if(!entry||!result.data)return {document,outcome:'skipped' as ScheduledRefreshOutcome};
  try{
    const fresh=importDraft(result.data,entry.draft.collectionIds,entry.draft.country,now);
    return applyScheduledCatalogRefresh(document,result.id,fresh,now,rates);
  }catch(error){return markCatalogRefreshFailed(document,result.id,error,now)}
}

/**
 * Rechecks at most five due, distinct-store cards. It reads the catalog again
 * after network work, so an editor's changes win over an older worker view.
 * Cards the store confirmed unchanged only get their check records (migration
 * 0030); the catalog is rewritten when a card changed or a public date is due.
 */
export async function refreshDueCatalog(now=Date.now(),fetcher:MerchantFetch=fetch):Promise<CatalogRefreshResult>{
  // Once after 8 December 2026 (and a no-op after): customer drafts and answers leave the catalog document.
  try{await moveCustomerSignalsOutOfCatalog(now)}
  catch(error){if(!(error instanceof HttpError&&error.status===409))console.error('Customer catalog signals move failed',error)}
  const source=await readCatalog();
  const candidates=dueCatalogEntries(source.document,now);
  if(!candidates.length)return blankResult();
  const checks=await mapWithConcurrency(candidates,maxParallelFetches,async entry=>{
    try{return {id:entry.id,sourceUrl:entry.draft.sourceUrl,data:await fetchProduct(entry.draft.sourceUrl,fetcher)} satisfies SourceCheck}
    catch(error){return {id:entry.id,sourceUrl:entry.draft.sourceUrl,error} satisfies SourceCheck}
  });
  const summary=blankResult(candidates.length),currentPricing=await pricing();
  for(let attempt=0;attempt<2;attempt++){
    const latest=await readCatalogForChecks();let document=latest.document;
    const checked:string[]=[];
    for(const check of checks){
      const entry=document.entries.find(item=>item.id===check.id);
      if(!entry||!isWatchedCatalogEntry(entry)||entry.draft.sourceUrl!==check.sourceUrl||(entry.refresh?.lastAttemptAt??entry.draft.checkedAt)>now){summary.skipped++;continue}
      const applied=applyResult(document,check,now,currentPricing.rates);document=applied.document;
      if(applied.outcome==='skipped'){summary.skipped++;continue}
      checked.push(check.id);
      summary.checked++;
      if(applied.outcome==='sold-out')summary.soldOut++;
      else summary[applied.outcome]++;
    }
    if(document.revision===latest.document.revision)return summary;
    try{
      await saveCatalogCheckRun(latest,document,checked,refreshActor,'catalog.refresh.scheduled',undefined,now);
      try{await pruneCatalogChecks(document)}catch(error){console.error('Catalog check records cleanup failed',error)}
      return summary;
    }catch(error){
      if(!(error instanceof HttpError)||error.status!==409||attempt===1)throw error;
      Object.assign(summary,blankResult(candidates.length));
    }
  }
  return summary;
}

/**
 * A live import updates the price or hides a listing with confirmed no stock. Runs after the answer is sent.
 */
export async function refreshCatalogFromLiveImport(sourceUrl:string,observation:SourceObservation,now=Date.now()){
  const soldOut=isConfirmedEbaySoldOut(observation.error);
  if(!soldOut&&!observation.data)return 0;
  const latest=await readCatalogForChecks();
  const entries=catalogEntriesForLiveSource(latest.document,sourceUrl,now,soldOut);
  if(!entries.length)return 0;
  const rates=soldOut?tariff.rates:(await pricing()).rates;
  let document=latest.document;
  for(const entry of entries)document=applyResult(document,{id:entry.id,sourceUrl:entry.draft.sourceUrl,...observation},now,rates).document;
  if(document.revision===latest.document.revision)return 0;
  try{await saveCatalogCheckRun(latest,document,entries.map(entry=>entry.id),refreshActor,'catalog.refresh.live-import',{sourceUrl},now)}
  catch(error){if(error instanceof HttpError&&error.status===409)return 0;throw error}
  return entries.length;
}
