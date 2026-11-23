import {z} from 'zod';
import {readCatalogSnapshot} from './catalog-server';
import {cookieConsentVersion} from './cookie-consent';
import {engagementBatchLimit,engagementDays,engagementProductId,engagementRetentionMs,engagementSearchTerm,hasEngagement,type EngagementBatch,type EngagementSummary} from './customer-engagement';
import {database} from './server';

const engagementSchema=z.object({
 id:z.string().uuid(),
 sessionId:z.string().uuid(),
 activeMs:z.number().int().min(0).max(engagementBatchLimit.activeMs),
 clicks:z.number().int().min(0).max(engagementBatchLimit.clicks),
 views:z.number().int().min(0).max(engagementBatchLimit.views),
 searches:z.array(z.string().max(80)).max(engagementBatchLimit.terms),
 products:z.array(z.string().max(100)).max(engagementBatchLimit.products),
}).strict();

export function parseCustomerEngagement(body:unknown):EngagementBatch|null{
 const parsed=engagementSchema.safeParse(body);
 if(!parsed.success)return null;
 const data=parsed.data;
 return {
  ...data,
  searches:data.searches.flatMap(value=>{const term=engagementSearchTerm(value);return term?[term]:[]}),
  products:data.products.filter(engagementProductId),
 };
}

const currentConsent=`user_id=? AND json_extract(state,'$.cookieConsent.version')=?
 AND json_type(state,'$.cookieConsent.analytics')='true'`;

export async function recordCustomerEngagement(accountId:string,batch:EngagementBatch,now=Date.now()){
 if(!hasEngagement(batch))return;
 const db=database();
 let products=batch.products;
 if(products.length){
  const consent=await db.prepare('SELECT 1 AS allowed FROM market_accounts WHERE '+currentConsent).bind(accountId,cookieConsentVersion).first();
  if(!consent)return;
  const {document}=await readCatalogSnapshot();
  const ids=new Set(document.entries.filter(entry=>entry.published).map(entry=>entry.id));
  products=products.filter(id=>ids.has(id));
 }
 if(!hasEngagement({...batch,products}))return;
 // Recheck the saved permission in the same statement as the insert so a concurrent withdrawal wins.
 await db.prepare(`INSERT INTO market_customer_engagement
  (account_id,batch_id,session_id,recorded_at,active_ms,clicks,views,searches,products)
  SELECT user_id,?,?,?,?,?,?,?,? FROM market_accounts WHERE `+currentConsent+' ON CONFLICT(account_id,batch_id) DO NOTHING')
  .bind(batch.id,batch.sessionId,now,batch.activeMs,batch.clicks,batch.views,JSON.stringify(batch.searches),JSON.stringify(products),accountId,cookieConsentVersion).run();
}

let nextPruneAt=0;
export async function pruneCustomerEngagement(now=Date.now()){
 if(now<nextPruneAt)return;
 nextPruneAt=now+60*60_000;
 try{
  const result=await database().prepare(`DELETE FROM market_customer_engagement WHERE rowid IN (
   SELECT rowid FROM market_customer_engagement WHERE recorded_at<? ORDER BY recorded_at LIMIT 1000
  )`).bind(now-engagementRetentionMs).run();
  if(result.meta.changes===1000)nextPruneAt=now+60_000;
 }catch(error){
  nextPruneAt=now+60_000;
  throw error;
 }
}

async function summary(accountId:string|undefined,now:number):Promise<EngagementSummary>{
 const db=database(),since=now-engagementRetentionMs;
 const filter=accountId===undefined?'recorded_at>=?':'account_id=? AND recorded_at>=?';
 const bindings=accountId===undefined?[since]:[accountId,since];
 const [totals,searches,products]=await Promise.all([
  db.prepare(`SELECT COUNT(DISTINCT account_id) AS customers,COUNT(DISTINCT account_id||':'||session_id) AS sessions,
   COALESCE(SUM(active_ms),0) AS active_ms,COALESCE(SUM(clicks),0) AS clicks,COALESCE(SUM(views),0) AS views,MAX(recorded_at) AS lastAt
   FROM market_customer_engagement WHERE `+filter).bind(...bindings)
   .first<{customers:number;sessions:number;active_ms:number;clicks:number;views:number;lastAt:number|null}>(),
  db.prepare(`SELECT item.value AS term,COUNT(*) AS count,MAX(recorded_at) AS lastAt
   FROM market_customer_engagement, json_each(searches) AS item WHERE `+filter+
   ' GROUP BY item.value ORDER BY count DESC,lastAt DESC,term LIMIT 30').bind(...bindings)
   .all<EngagementSummary['searches'][number]>(),
  db.prepare(`SELECT item.value AS id,COUNT(*) AS count
   FROM market_customer_engagement, json_each(products) AS item WHERE `+filter+' GROUP BY item.value ORDER BY count DESC,id LIMIT 30')
   .bind(...bindings).all<EngagementSummary['products'][number]>(),
 ]);
 return {days:engagementDays,customers:totals?.customers??0,sessions:totals?.sessions??0,
  activeSeconds:Math.floor((totals?.active_ms??0)/1000),clicks:totals?.clicks??0,views:totals?.views??0,lastAt:totals?.lastAt??null,searches:searches.results,products:products.results};
}

export const customerEngagement=(accountId:string,now=Date.now())=>summary(accountId,now);
export const storefrontEngagement=(now=Date.now())=>summary(undefined,now);
