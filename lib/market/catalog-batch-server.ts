import {database,HttpError} from './server';
import {catalogBatchStepSize,finalizeBatch,retryBatch,type CatalogBatchJob} from './catalog-batch';
import {createBatchStore} from './catalog-batch-store';
import {readCatalog} from './catalog-server';
import {processCatalogBatch} from './catalog-import-server';

const store=createBatchStore(database,()=>new HttpError(413,'Слишком много ссылок для одного задания.'));
export const readBatch=store.read;
const writeBatch=store.write;

export async function startBatch(owner:string,input:Pick<CatalogBatchJob,'urls'|'country'|'collectionIds'>,principal:{email:string;method:string}){
 const old=await readBatch(owner);
 if(old&&old.job.status!=='completed')throw new HttpError(409,'Сначала завершите текущее задание импорта.');
 const job:CatalogBatchJob={...input,principal,urls:[...new Set(input.urls.map(url=>url.trim()).filter(Boolean))],id:crypto.randomUUID(),status:'running',results:[],leaseUntil:0,updatedAt:Date.now()};
 if(!job.urls.length)throw new HttpError(400,'Добавьте ссылки.');
 const saved=await writeBatch(owner,job,old?.raw??null);
 if(!saved)throw new HttpError(409,'Задание изменилось. Обновите страницу.');
 return saved;
}

export async function controlBatch(owner:string,id:string,resume:boolean,principal?:{email:string;method:string}){
 const row=await readBatch(owner);
 if(!row||row.job.id!==id)throw new HttpError(404,'Задание не найдено.');
 const status=resume?'running':'paused';
 if(row.job.status==='completed'||(row.job.status===status&&(!resume||!principal||
    (row.job.principal?.email===principal.email&&row.job.principal.method===principal.method))))return row.job;
 const reset=resume&&row.job.status==='paused'?{retryAt:undefined,consecutiveErrors:undefined,message:undefined}:{};
 const job:CatalogBatchJob={...row.job,...reset,...(resume&&principal?{principal}:{}),status,updatedAt:Date.now()};
 const saved=await writeBatch(owner,job,row.raw);
 if(!saved)throw new HttpError(409,'Задание изменилось. Повторите действие.');
 return saved;
}

export async function claimBatch(owner:string,id:string){
 const row=await readBatch(owner);
 if(!row||row.job.id!==id)throw new HttpError(404,'Задание не найдено.');
 const now=Date.now();
 if(row.job.status!=='running'||row.job.leaseUntil>now||(row.job.retryAt??0)>now)return {job:row.job};
 const leaseId=crypto.randomUUID();
 const job=await writeBatch(owner,{...row.job,leaseId,leaseUntil:now+180_000,updatedAt:now},row.raw);
 if(!job)return {job:(await readBatch(owner))?.job};
 return {job,claim:leaseId,urls:job.urls.slice(job.results.length,job.results.length+catalogBatchStepSize)};
}

async function settleBatch(owner:string,id:string,claim:string,update:(job:CatalogBatchJob)=>CatalogBatchJob){
 for(let attempt=0;attempt<3;attempt++){
  const row=await readBatch(owner);
  if(!row||row.job.id!==id||row.job.leaseId!==claim)return row?.job;
  const saved=await writeBatch(owner,update(row.job),row.raw);
  if(saved)return saved;
  // A pause or resume can change the record without replacing the active lease.
 }
 return (await readBatch(owner))?.job;
}

export function finishBatch(owner:string,id:string,claim:string,results:CatalogBatchJob['results']){
 return settleBatch(owner,id,claim,job=>finalizeBatch(job,results,Date.now()));
}

function batchFailureMessage(error:unknown){
 if(error instanceof HttpError){
  if(error.message==='err_33')return 'Подборка, выбранная для этого импорта, недоступна.';
  if(error.status===409)return 'Каталог изменился во время импорта. Повторим сохранение.';
  if(error.status===413)return 'Достигнут предел объёма каталога или задания.';
 }
 return 'Не удалось обработать текущую часть импорта.';
}

/** Advance only the claimed slice. The browser and scheduler share retry state and do not drop its links. */
export async function runBatchStep(user:{userId:string;email:string},id:string){
 const claimed=await claimBatch(user.userId,id);
 const {job:current,claim,urls}=claimed;
 if(!claim||!current||!urls)return {job:current};
 try{
  const {document:initial}=await readCatalog();
  const {document,results}=await processCatalogBatch(initial,user,{urls,collectionIds:current.collectionIds,country:current.country});
  const job=await finishBatch(user.userId,id,claim,results);
  const end=current.results.length+results.length;
  if(job?.id!==id||job.results.length<end)return {job};
  return {job,document,results:job.results.slice(current.results.length,end)};
 }catch(error){
  const message=batchFailureMessage(error);
  console.warn('Catalog import batch step failed',{reason:error instanceof HttpError?error.status:'unexpected'});
  const job=await settleBatch(user.userId,id,claim,latest=>retryBatch(latest,message,Date.now()));
  return {job,failure:true};
 }
}
