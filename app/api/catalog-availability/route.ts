import {z} from 'zod';
import {identity,sameOrigin,requestJson,json,failure,HttpError,database} from '@/lib/market/server';
import {readCatalogSnapshot} from '@/lib/market/catalog-server';
import {catalogAvailabilityReport} from '@/lib/market/catalog-editor';
import {saveAvailabilityReport} from '@/lib/market/catalog-signals-server';

const reportSchema=z.object({
  productId:z.string().min(1).max(100),sourceUrl:z.string().url().max(3000),
  answer:z.enum(['available','unavailable']),variant:z.string().trim().max(140).optional(),
});

/** A customer's stock answer goes to its own table (migration 0029); the shared catalog is not rewritten. */
export async function POST(request:Request){try{
  sameOrigin(request);const user=await identity(),payload=reportSchema.safeParse(await requestJson(request,10000));
  if(!payload.success)throw new HttpError(400,'Не удалось сохранить ответ о наличии.');
  const now=Date.now(),key=`${user.userId}:catalog-availability:${Math.floor(now/86400000)}`,db=database();
  const limit=await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key,now+172800000).first<{count:number}>();
  if(!limit||limit.count>30)throw new HttpError(429,'Лимит сообщений на сегодня исчерпан.');
  const {document}=await readCatalogSnapshot();
  let report;try{report=catalogAvailabilityReport(document,{...payload.data,reporterId:user.userId},now)}catch(error){throw new HttpError(400,(error as Error).message)}
  await saveAvailabilityReport(report,now);
  return json({saved:true,revision:document.revision});
}catch(error){return failure(error,request)}}
