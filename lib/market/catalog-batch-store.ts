import {batchJobSchema,type CatalogBatchJob} from './catalog-batch.ts';

const batchValueLimit=500_000;
const encoder=new TextEncoder();
const bytes=(value:string)=>encoder.encode(value).length;

function fitDiagnostic(text:string|undefined,budget:number,field:string){
 if(text===undefined)return undefined;
 // Include the leading comma, field name, colon and the serialized string.
 const available=budget-field.length-4;
 if(bytes(JSON.stringify(text))<=available)return text;
 if(available<5)return undefined;
 let start=0,end=Math.min(text.length,available);
 while(start<end){
  const length=Math.ceil((start+end)/2);
  if(bytes(JSON.stringify(text.slice(0,length)+'…'))<=available)start=length;
  else end=length-1;
 }
 // JSON escapes a split surrogate. Keep diagnostic text displayable.
 return text.slice(0,start).replace(/[\uD800-\uDBFF]$/,'')+'…';
}

function serializeBatch(job:CatalogBatchJob,tooLarge:()=>Error){
 const parsed=batchJobSchema.parse(job),value=JSON.stringify(parsed);
 if(bytes(value)<=batchValueLimit)return {value,job:parsed};
 const compact=parsed.results.map(result=>({...result,note:undefined,reason:undefined}));
 const minimum=bytes(JSON.stringify({...parsed,results:compact}));
 if(minimum>batchValueLimit)throw tooLarge();
 // Reserve space for progress and use the remaining budget for diagnostics. An accepted job
 // must keep recording completed items even when stores return unusually long messages.
 const details=parsed.results.reduce((total,{note,reason})=>total+Number(note!==undefined)+Number(reason!==undefined),0);
 const budget=Math.floor((batchValueLimit-minimum)/Math.max(details,1));
 const next={...parsed,results:parsed.results.map(result=>({
  ...result,note:fitDiagnostic(result.note,budget,'note'),reason:fitDiagnostic(result.reason,budget,'reason'),
 }))};
 return {value:JSON.stringify(next),job:next};
}

/** D1 compare-and-swap: an absent row and an existing revision are distinct cases. */
export function createBatchStore(db:()=>D1Database,tooLarge:()=>Error){
 const key=(owner:string)=>`catalog-batch:${owner}`;
 return {
  async read(owner:string){const row=await db().prepare('SELECT value FROM market_settings WHERE key=?').bind(key(owner)).first<{value:string}>();return row?{raw:row.value,job:batchJobSchema.parse(JSON.parse(row.value))}:undefined;},
  async write(owner:string,job:CatalogBatchJob,previous:string|null){
   const serialized=serializeBatch(job,tooLarge),value=serialized.value;
   const stmt=previous===null
    ?db().prepare('INSERT INTO market_settings(key,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO NOTHING').bind(key(owner),value,Date.now(),owner)
    :db().prepare('UPDATE market_settings SET value=?,updated_at=?,updated_by=? WHERE key=? AND value=?').bind(value,Date.now(),owner,key(owner),previous);
   const result=await stmt.run();return result.meta.changes?serialized.job:undefined;
  },
 };
}
