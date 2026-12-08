import {publicBatchJob} from '@/lib/market/catalog-batch';
import {publicSaleJob} from '@/lib/market/catalog-sale';
import {importFailureText,invalidLinkText,readForImport,saveCatalogItem,storePageUrl,readStoreHealth,mapMerchantConcurrent,processCatalogBatch} from '@/lib/market/catalog-import-server';
import {readBatch,startBatch,controlBatch,runBatchStep} from '@/lib/market/catalog-batch-server';
import {z} from 'zod';
import {identity,requirePermission,sameOrigin,requestJson,json,failure,HttpError,pricing,rateLimit} from '@/lib/market/server';
import {catalogSaleRunner,validatedSaleSource} from '@/lib/market/catalog-sale-server';
import {readCatalogSnapshot,persistCatalog,readOperatorCatalog,readOperatorCatalogView,operatorCatalogView} from '@/lib/market/catalog-server';
import {customerLinkIdPrefix,forgetCustomerLinks,promoteCustomerLinks} from '@/lib/market/catalog-signals-server';
import {catalogDraftSchema,collectionSchema,canonicalCatalogUrl,importDraft,changeCatalog,applyCatalogRecheck,catalogMaxEntries,catalogRecheckBatchSize,type CatalogRecheckOutcome,type CatalogRecheckPatch} from '@/lib/market/catalog-editor';
import {fetchProduct,fetchCollectionLinks,ManualEntryFallbackError} from '@/lib/importer/fetch';
import {acquireCatalogRefreshLease,refreshDueCatalog} from '@/lib/market/catalog-refresh';
import {catalogMerchantRequest as merchantRequest} from '@/lib/importer/worker-fetch';
import {apiErrorMessage,requestLocale} from '@/lib/market/i18n';
import {publicCatalogCache} from '@/lib/market/catalog-list';
import {loadPublicCatalogList} from '@/lib/market/public-catalog-server';
import {homeCatalogPreview} from '@/lib/market/catalog-teaser';

const ids=z.array(z.string().min(1).max(100)).min(1).max(catalogMaxEntries);
/** Links per pasted batch; every link in it is read from its store at the same time. */
const catalogImportBatchMax=25;
const commandSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('batch-start'),urls:z.array(z.string().max(3000)).min(1).max(500),collectionIds:z.array(z.string().max(80)).max(20),country:z.string().max(80)}),
  z.object({kind:z.literal('batch-step'),id:z.string().min(1).max(100),jobOnly:z.boolean().optional()}),
  z.object({kind:z.literal('batch-control'),id:z.string().min(1).max(100),resume:z.boolean()}),
  z.object({kind:z.literal('sale-start'),url:z.string().max(3000),collectionIds:z.array(z.string().max(80)).max(20),country:z.string().max(80)}),
  z.object({kind:z.literal('sale-step'),id:z.string().min(1).max(100)}),
  z.object({kind:z.literal('sale-control'),id:z.string().min(1).max(100),resume:z.boolean()}),
  z.object({kind:z.literal('import'),url:z.string().max(3000),collectionIds:z.array(z.string().max(80)).max(20),country:z.string().max(80)}),
  z.object({kind:z.literal('import-batch'),urls:z.array(z.string().max(3000)).min(1).max(catalogImportBatchMax),collectionIds:z.array(z.string().max(80)).max(20),country:z.string().max(80)}),
  z.object({kind:z.literal('discover'),url:z.string().max(3000)}),
  z.object({kind:z.literal('recheck'),ids:z.array(z.string().min(1).max(100)).min(1).max(catalogRecheckBatchSize),patchOnly:z.boolean().optional()}),
  z.object({kind:z.literal('refresh-due')}),
  z.object({kind:z.literal('edit'),id:z.string().max(100),draft:catalogDraftSchema}),
  z.object({kind:z.literal('publish'),ids}),z.object({kind:z.literal('confirm'),ids}),z.object({kind:z.literal('hide'),ids}),z.object({kind:z.literal('delete-drafts'),ids}),
  z.object({kind:z.literal('collection'),collection:collectionSchema}),
]);

async function catalogSource(url:string){
  try{return canonicalCatalogUrl(await storePageUrl(url))}
  catch(error){throw new HttpError(400,invalidLinkText(error))}
}

export async function GET(request:Request){try{
  const params=new URL(request.url).searchParams;
  const admin=params.get('admin')==='1';
  if(admin){
    const user=await identity();
    await requirePermission(user,'catalog.manage');
    const [document,saleJob,batchJob,storeHealth]=await Promise.all([
      readOperatorCatalogView(),
      catalogSaleRunner(user).read(user.userId).then(publicSaleJob),
      readBatch(user.userId).then(row=>publicBatchJob(row?.job)),
      readStoreHealth(),
    ]);
    return json({document,saleJob,batchJob,catalogFormat:'chunks-v2',storeHealth});
  }
  if(params.get('view')==='home'){
    const {products,pricing}=await loadPublicCatalogList();
    return Response.json(homeCatalogPreview(products,pricing),{headers:{'Cache-Control':publicCatalogCache}});
  }
  // The public list is the same for every visitor (no session is read, nothing personal in it) and leaves the options,
  // galleries and descriptions to GET /api/catalog/<id> (lib/market/catalog-list.ts): browsers keep it a minute and
  // may show it for ten more while they ask again (3 November 2026).
  return Response.json(await loadPublicCatalogList(),{headers:{'Cache-Control':publicCatalogCache}});
}catch(error){return failure(error,request)}}
export async function POST(request:Request){try{
  sameOrigin(request);const user=await identity();await requirePermission(user,'catalog.manage');
  const payload=z.object({revision:z.number().int().nonnegative(),command:commandSchema}).safeParse(await requestJson(request,200000));
  if(!payload.success)throw new HttpError(400, 'err_30');
  const {revision}=payload.data;let {command}=payload.data;
  if(command.kind==='batch-start'){
    const {document}=await readCatalogSnapshot();if(command.collectionIds.some(id=>!document.collections.some(c=>c.id===id)))throw new HttpError(400,'err_33');
    return json({batchJob:publicBatchJob(await startBatch(user.userId,command,{email:user.email,method:user.method}))});
  }
  if(command.kind==='batch-control')return json({batchJob:publicBatchJob(await controlBatch(user.userId,command.id,command.resume,{email:user.email,method:user.method}))});
  if(command.kind==='batch-step'){
    const {job,document,results}=await runBatchStep(user,command.id);
    return json({document:command.jobOnly||!document?undefined:await operatorCatalogView(document),results,batchJob:publicBatchJob(job)});
  }
  if(command.kind==='sale-start'||command.kind==='sale-step'||command.kind==='sale-control'){
    await rateLimit(user.userId+':catalog-sale',30,60000);
    const runner=catalogSaleRunner(user);
    if(command.kind==='sale-start'){
      const {document}=await readCatalogSnapshot();if(command.collectionIds.some(id=>!document.collections.some(c=>c.id===id)))throw new HttpError(400,'err_33');
      return json({saleJob:publicSaleJob(await runner.start(user.userId,{sourceUrl:validatedSaleSource(command.url),country:command.country,collectionIds:command.collectionIds},{email:user.email,method:user.method}))});
    }
    if(command.kind==='sale-control')return json({saleJob:publicSaleJob(await runner.control(user.userId,command.id,command.resume,{email:user.email,method:user.method}))});
    const saleJob=await runner.step(user.userId,command.id);
    return json({saleJob:publicSaleJob(saleJob)});
  }
  if(command.kind==='discover'){
    const sourceUrl=await catalogSource(command.url);
    try{return json({urls:await fetchCollectionLinks(sourceUrl,merchantRequest)})}
    catch(error){throw new HttpError(422,importFailureText(error))}
  }
  if(command.kind==='refresh-due'){
    const release=await acquireCatalogRefreshLease();
    try{
      const refreshResult=await refreshDueCatalog(Date.now(),merchantRequest);
      return json({document:await readOperatorCatalogView(),refreshResult});
    }finally{
      try{await release()}catch(error){console.error('Catalog refresh lease release failed',error)}
    }
  }
  const {document,raw}=await readOperatorCatalog();
  if(document.revision!==revision)throw new HttpError(409, 'err_31');
  // Customer links wait in their own table (migration 0028). Deleting one never touches the catalog; any other
  // command brings the named links into the catalog first and forgets them once the catalog write succeeds.
  if(command.kind==='delete-drafts'){
    const present=new Set(document.entries.map(entry=>entry.id)),ids=[...new Set(command.ids)];
    const links=ids.filter(id=>id.startsWith(customerLinkIdPrefix)&&!present.has(id));
    if(links.length){
      await forgetCustomerLinks(links);
      if(links.length===ids.length)return json({document:await operatorCatalogView(document)});
      command={...command,ids:ids.filter(id=>!links.includes(id))};
    }
  }
  const promoted=command.kind==='edit'?await promoteCustomerLinks(document,[command.id])
    :command.kind==='publish'||command.kind==='confirm'||command.kind==='hide'||command.kind==='recheck'?await promoteCustomerLinks(document,command.ids):[];
  const forgetPromoted=async()=>{if(promoted.length)await forgetCustomerLinks(promoted).catch(error=>console.error('Customer catalog links cleanup failed',error))};
  if(command.kind==='recheck'){
    // Read each source once, then apply the observation to each selected entry in a single conditional write.
    const entriesById=new Map(document.entries.map(entry=>[entry.id,entry]));
    const targets=[...new Set(command.ids)].map(id=>({id,entry:entriesById.get(id)}));
    const urls=[...new Set(targets.flatMap(({entry})=>entry?[entry.draft.sourceUrl]:[]))];
    const [fetched,currentPricing]=await Promise.all([
      mapMerchantConcurrent(urls,url=>fetchProduct(url,merchantRequest).then(data=>({data}),(error:unknown)=>({error}))),
      urls.length?pricing():undefined,
    ]);
    const bySource=new Map(urls.map((url,index)=>[url,fetched[index]]));
    const outcomes=targets.map(({entry,id}):CatalogRecheckOutcome=>{
      if(!entry)return {id,status:'missing'};
      const now=Date.now();
      try{
        const read=bySource.get(entry.draft.sourceUrl);
        if(!read)throw new Error('Нет ссылки на магазин');
        if('error' in read)throw read.error;
        const fresh=importDraft(read.data,entry.draft.collectionIds,entry.draft.country,now);
        return applyCatalogRecheck(document,entry,{draft:fresh},now,currentPricing?.rates);
      }catch(error){
        const reason=error instanceof ManualEntryFallbackError?error.reason:error instanceof Error&&error.name==='AbortError'?'timeout':undefined;
        return applyCatalogRecheck(document,entry,{error,reason},now);
      }
    });
    if(urls.length){
      document.revision++;
      await persistCatalog(document,raw,user,'catalog.recheck',{ids:targets.filter(({entry})=>entry).map(({id})=>id)});
      await forgetPromoted();
    }
    const locale=requestLocale(request);
    const recheckResults=outcomes.map(({id,status,message})=>{
      const label=entriesById.get(id)?.draft.name||id;
      if(status==='checked')return `${label}: проверено`;
      const detail=message??(status==='missing'?'товар не найден':'требуется проверка');
      return `${label}: ${locale==='ru'?detail:apiErrorMessage(status==='missing'?404:422,locale)}`;
    });
    const summary={recheckResults,recheckOutcomes:outcomes};
    if(!command.patchOnly)return json({document:await operatorCatalogView(document),...summary});
    const recheckPatch:CatalogRecheckPatch={
      fromRevision:revision,revision:document.revision,
      entries:targets.flatMap(({entry})=>entry?[entry]:[]),
      availabilityReports:document.availabilityReports,
    };
    return json({recheckPatch,...summary});
  }
  if(command.kind==='import'||command.kind==='import-batch'){
    // No per-minute cap on the operator (owner, 27 October 2026: a large batch should run through in one go). The stores
    // are protected by the reads themselves: at most two at a time per store and eight in all (mapMerchantConcurrent).
    if(command.kind==='import-batch'){
      const batch=await processCatalogBatch(document,user,command);
      return json({...batch,document:await operatorCatalogView(batch.document)});
    }
    // A link outside the store list or a malformed line is the operator's input error, not a service failure.
    const sourceUrl=await catalogSource(command.url);
    if(command.collectionIds.some(id=>!document.collections.some(c=>c.id===id)))throw new HttpError(400, 'err_33');
    const read=await readForImport(sourceUrl,command.collectionIds,command.country);
    if(read.sourceUnavailable&&!read.draft.name&&!read.manual)throw new HttpError(422,read.failureMessage||'Магазин не отдал данные товара.');
    const {document:next,result}=await saveCatalogItem(document,user,read);
    const {id:importedId,note:importNote,...outcome}=result;
    return json({document:await operatorCatalogView(next),importedId,importNote,...outcome});
  }
  const report=command.kind==='publish'||command.kind==='confirm'?{published:0,skipped:[] as string[],skippedIds:[] as string[]}:undefined;
  const currentPricing=report?await pricing():undefined;
  let next;try{next=changeCatalog(document,command,Date.now(),currentPricing,report)}catch(error){throw new HttpError(400,(error as Error).message)}
  const auditDetails='ids' in command?{ids:[...new Set(command.ids)]}:undefined;
  await persistCatalog(next,raw,user,'catalog.'+command.kind,auditDetails);
  await forgetPromoted();
  return json({document:await operatorCatalogView(next),...report});
}catch(error){return failure(error,request)}}
