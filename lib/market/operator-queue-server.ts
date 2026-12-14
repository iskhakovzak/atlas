import {telegramPublicProfile} from '../auth/telegram-contact.ts';
import {stateSchema} from './domain.ts';
import {
 operatorQueueMaxPageSize,operatorQueuePageSize,parseQueueCursor,queueCursor,queuePhoneDigits,slimQueueAccount,
 type OperatorQueueCounts,type OperatorQueueRequest,type OperatorQueueResponse,type OperatorQueueTab,type OperatorQueueTask,
} from './operator-queue.ts';

export type QueueStatement={bind(...values:unknown[]):QueueStatement;all<T=Record<string,unknown>>():Promise<{results:T[]}>};
export type QueueDb={prepare(sql:string):QueueStatement};
export type OperatorQueueQuery={
 tab:OperatorQueueTab|'all';q?:string;cursor?:string|null;limit?:number;order?:string;stage?:number;
 task?:OperatorQueueTask;sort?:'newest'|'oldest';
 /** Derived from the signed-in viewer's supporting permissions, never from the URL. */
 allowTelegram?:boolean;
};

const value=(path:string)=>`json_extract(o.value,'$.${path}')`;
const account=(path:string)=>`json_extract(a.state,'$.${path}')`;
const id=value('id'),batch=value('batchId'),status=value('status');
const notCancelled=`COALESCE(${value('cancelled')},0)=0`;
const inProgress=`${notCancelled} AND ${status}<5`;
const taskChecks:Record<OperatorQueueTask,string>={
 new:`${inProgress} AND EXISTS (SELECT 1 FROM market_order_requests r
   WHERE r.account_id=a.user_id AND r.batch_id=${batch} AND r.operator_confirmed_at IS NULL)`,
 prepayment:`${inProgress} AND ${status}=0 AND ${value('payment.status')}='pending'
   AND NOT (COALESCE(${value('manualCheckout')},0)=1 AND COALESCE(${value('payment.onReceipt')},0)=1)`,
 tracking:`${inProgress} AND ${status}=3 AND ${value('parcel.trackingNumber')} IS NULL`,
 pickup:`${inProgress} AND ${status}=4 AND ${value('transitStage')}='tashkent' AND ${value('pickupReadyAt')} IS NOT NULL`,
};
const issueOpen=`(${value('issueCase.status')} IS NOT NULL AND ${value('issueCase.status')}<>'resolved')`;
const hasStatus=(path:string,expected:string)=>`EXISTS (SELECT 1 FROM json_each(o.value,'$.${path}') x WHERE json_extract(x.value,'$.status')='${expected}')`;
const claimPending=hasStatus('claims','submitted');
const unapprovedExtra=(path:string,approved:string)=>`(${value(path)}>0 AND COALESCE(${value(approved)},0)=0)`;

type QueueSearch={cte?:string;predicate:string;params:unknown[]};
const noSearch:QueueSearch={predicate:'1',params:[]};

/** SQLite lower/NOCASE covers ASCII only. Match both cases of each letter without a database extension. */
function searchPattern(query:string){
 const parts=Array.from(query.replace(/\s+/g,' '),character=>{
  if(character===' ')return '*';
  if(character==='*')return '[*]';
  if(character==='?')return '[?]';
  if(character==='[')return '[[]';
  const lower=character.toLowerCase(),upper=character.toUpperCase();
  return lower!==upper&&Array.from(lower).length===1&&Array.from(upper).length===1?`[${lower}${upper}]`:character;
 });
 return '*'+parts.join('')+'*';
}

const phoneSeparators=[' ', '+', '-', '(', ')', '.', '\t', '\n', '\r', '\u00a0', '\u202f'];
const phoneSql=(field:string)=>phoneSeparators.reduce((sql,separator)=>`replace(${sql},'${separator}','')`,field);
const handlePattern=/^(?:@|(?:https?:\/\/)?(?:www\.)?t\.me\/)([a-z0-9_]{4,32})\/?$/i;
const telegramInput=/^(?:@|(?:https?:\/\/)?(?:www\.)?t\.me\/)/i;

// A checkout confirmation proves only its own batch, and only until the buyer edits their contact.
// A current account link takes priority. Ambiguous or reassigned subjects must never route a message.
const linkedTelegram="l.user_id=a.user_id AND substr(l.subject,1,3)='tg:'";
const telegramSubject=`(CASE
 WHEN substr(a.user_id,1,3)='tg:' THEN
   CASE WHEN NOT EXISTS (SELECT 1 FROM market_auth_links l WHERE l.subject=a.user_id) THEN a.user_id END
 WHEN EXISTS (SELECT 1 FROM market_auth_links l WHERE ${linkedTelegram}) THEN
   (SELECT min(l.subject) FROM market_auth_links l WHERE ${linkedTelegram} HAVING count(*)=1)
 ELSE (SELECT min(r.telegram_subject) FROM market_order_requests r
   WHERE r.account_id=a.user_id AND r.batch_id=${batch} AND r.confirmed_at IS NOT NULL
     AND r.contact_proof_at=COALESCE(${account('launchContact.savedAt')},0)
     AND substr(r.telegram_subject,1,3)='tg:'
     AND NOT EXISTS (SELECT 1 FROM market_auth_links l WHERE l.subject=r.telegram_subject)
   HAVING count(DISTINCT r.telegram_subject)=1)
 END)`;

// Telegram usernames can be reused. Search and display both follow the latest known owner.
const handleOwner=(name:string)=>`(SELECT t.subject FROM market_telegram_contacts t
 WHERE t.username=${name} COLLATE NOCASE ORDER BY t.updated_at DESC,t.subject DESC LIMIT 1)`;
const telegramName=`(SELECT c.username FROM market_telegram_contacts c
 WHERE c.subject=${telegramSubject} AND c.subject=${handleOwner('c.username')})`;
const telegramSearch=(handle:string):QueueSearch=>({
 predicate:`${telegramSubject}=${handleOwner('?')}`,params:[handle],
});

function queueSearch(query:OperatorQueueQuery):QueueSearch{
 const input=query.q?.trim();
 if(query.order||!input)return noSearch;
 if(telegramInput.test(input)){
  const handle=handlePattern.exec(input)?.[1];
  return handle&&query.allowTelegram?telegramSearch(handle):{predicate:'0',params:[]};
 }
 const needle=input.replace(/^#(?=(?:AT-|[a-f0-9]{12})[a-f0-9-]*$)/i,'');
 const digits=queuePhoneDigits(needle),pattern=searchPattern(needle);
 const matches=(field:string)=>`${field} GLOB (SELECT pattern FROM queue_needle)`;
 // Search the order's own address snapshot. Never substitute a recipient added to the account later.
 const delivery=['region','city','address','postalCode'].map(field=>`COALESCE(${value('delivery.'+field)},'')`);
 const fields=[
  id,batch,value('product.name'),value('product.brand'),value('variant'),value('parcel.trackingNumber'),
  'a.user_id','a.name',account('communication.email'),account('communication.phone'),account('launchContact.phone'),
  value('delivery.recipient'),value('delivery.phone'),...delivery,delivery.join("||', '||"),
 ];
 const checks=fields.map(matches);
 const bare=query.allowTelegram&&telegramPublicProfile(input)?telegramSearch(input):null;
 if(bare)checks.push(bare.predicate);
 checks.push(`EXISTS (SELECT 1 FROM market_order_requests r
  WHERE r.account_id=a.user_id AND r.batch_id=${batch} AND ${matches('r.id')})`);
 if(needle.includes('@'))checks.push(`EXISTS (SELECT 1 FROM market_auth_links l
  WHERE l.user_id=a.user_id AND substr(l.subject,1,6)='email:' AND ${matches('l.contact')})`);
 if(digits){
  const hasDigits=(field:string)=>`instr(${phoneSql(field)},(SELECT digits FROM queue_needle))>0`;
  checks.push(
   ...[account('communication.phone'),account('launchContact.phone'),value('delivery.phone')].map(hasDigits),
   `(substr(a.user_id,1,6)='phone:' AND ${hasDigits('substr(a.user_id,7)')})`,
   `EXISTS (SELECT 1 FROM market_auth_links l
    WHERE l.user_id=a.user_id AND substr(l.subject,1,6)='phone:' AND ${hasDigits('l.contact')})`,
  );
 }
 return {
  cte:'queue_needle(pattern,digits) AS (VALUES (?,?)),',
  predicate:checks.join(' OR '),
  params:[pattern,digits??null,...(bare?.params??[])],
 };
}

/** Canonical state is read inside SQLite. Keep the SQL flags equivalent to queueTabsOf and parcelStageOf. */
function queueFacts(search:QueueSearch=noSearch,task='1'){
 return `WITH ${search.cte??''}
  credits AS MATERIALIZED (
   SELECT a.user_id AS account_id,json_extract(e.value,'$.orderId') AS order_id,
         SUM(json_extract(e.value,'$.amount')) AS amount
   FROM market_accounts a,json_each(a.state,'$.entries') e
   WHERE json_extract(e.value,'$.credit')='customer-credit'
   GROUP BY a.user_id,json_extract(e.value,'$.orderId')
  ),
  order_facts AS MATERIALIZED (
   SELECT a.user_id AS account_id,${id} AS id,${batch} AS batch_id,
     COALESCE(${value('createdAt')},0) AS created_at,
     (${inProgress}) AS active,
     (${issueOpen} OR (${notCancelled} AND (
       ${unapprovedExtra('settlement.extra','extraApproved')} OR
       ${unapprovedExtra('storeShippingSettlement.extra','storeShippingExtraApproved')} OR
       ${unapprovedExtra('customsSettlement.extra','customsExtraApproved')} OR
       ${hasStatus('changeRequests','pending')} OR ${hasStatus('extraCharges','pending')} OR
       ${claimPending} OR ${value('warehouseInspection.condition')} IN ('damaged','mismatch')
     ))) AS attention,
     ((NOT (${notCancelled}) OR ${status}=5) AND NOT ${issueOpen} AND NOT ${claimPending}) AS done,
     (NOT (${notCancelled}) OR ${value('payment.status')}='refunded' OR COALESCE(c.amount,0)>0) AS refunds,
     (${notCancelled} AND ${status}=2) AS weighing,
     CASE WHEN NOT (${notCancelled}) THEN NULL WHEN ${status}>=5 THEN 7
       WHEN ${status}=4 AND ${value('transitStage')}='tashkent' THEN 6
       WHEN ${status}=4 AND ${value('transitStage')}='customs' THEN 5
       ELSE ${status} END AS stage,
     (${search.predicate}) AS matches_search, (${task}) AS matches_task
   FROM market_accounts a JOIN json_each(a.state,'$.orders') o
   LEFT JOIN credits c ON c.account_id=a.user_id AND c.order_id=${id}
   WHERE json_type(o.value,'$.id')='text'
  )`;
}

const countsSql=`COALESCE(SUM(active),0) AS active, COALESCE(SUM(attention),0) AS attention,
 COALESCE(SUM(done),0) AS done, COALESCE(SUM(refunds),0) AS refunds, COALESCE(SUM(weighing),0) AS weighing`;
const countFields=({active,attention,done,refunds,weighing}:OperatorQueueCounts)=>({active,attention,done,refunds,weighing});
type PageItem={accountId:string;id:string;createdAt:number;batchId?:string};
type AccountRow={
 user_id:string;name:string;revision:number;updated_at:number;
 communication:string|null;orders:string;entries:string;notifications:string;requests:string;telegram:string|null;
};

/** Load full JSON only for the page and its checkout siblings, with their related entries and request state. */
async function pageAccounts(db:QueueDb,page:PageItem[],allowTelegram=false){
 if(!page.length)return [];
 const selected=new Map<string,Set<string>>();
 for(const item of page){
  const ids=selected.get(item.accountId)??new Set<string>();
  ids.add(item.id);
  selected.set(item.accountId,ids);
 }
 const {results}=await db.prepare(`WITH selected AS MATERIALIZED (
   SELECT json_extract(value,'$.accountId') AS account_id,json_extract(value,'$.id') AS order_id,
     json_extract(value,'$.batchId') AS batch_id FROM json_each(?)
  ),
  related_orders AS MATERIALIZED (
   SELECT a.user_id AS account_id,${id} AS order_id,o.value AS order_value,o.key AS position,
     ${allowTelegram?telegramName:'NULL'} AS username
   FROM market_accounts a,json_each(a.state,'$.orders') o
   WHERE a.user_id IN (SELECT account_id FROM selected)
     AND ((a.user_id,${id}) IN (SELECT account_id,order_id FROM selected)
       OR (a.user_id,${batch}) IN (SELECT account_id,batch_id FROM selected WHERE batch_id IS NOT NULL))
  )
  SELECT a.user_id,a.name,a.revision,a.updated_at,${account('communication')} AS communication,
   (SELECT json_group_object(order_id,username) FROM related_orders WHERE account_id=a.user_id AND username IS NOT NULL) AS telegram,
   (SELECT json_group_array(json(order_value)) FROM (
     SELECT order_value FROM related_orders WHERE account_id=a.user_id ORDER BY position
   )) AS orders,
   (SELECT json_group_array(json(e.value)) FROM json_each(a.state,'$.entries') e
    WHERE (a.user_id,json_extract(e.value,'$.orderId')) IN (SELECT account_id,order_id FROM related_orders)) AS entries,
   (SELECT json_group_array(json(n.value)) FROM json_each(a.state,'$.notifications') n
    WHERE (a.user_id,json_extract(n.value,'$.orderId')) IN (SELECT account_id,order_id FROM related_orders)) AS notifications,
   (SELECT json_group_object(r.batch_id,json_object(
     'id',r.id,'confirmedAt',r.confirmed_at,'operatorConfirmedAt',r.operator_confirmed_at
    )) FROM market_order_requests r WHERE r.account_id=a.user_id
    AND (r.account_id,r.batch_id) IN (SELECT account_id,batch_id FROM selected WHERE batch_id IS NOT NULL)) AS requests
  FROM market_accounts a WHERE a.user_id IN (SELECT account_id FROM selected)`).bind(JSON.stringify(page)).all<AccountRow>();
 return results.map(row=>{
  const state=stateSchema.parse({
   orders:JSON.parse(row.orders),entries:JSON.parse(row.entries),notifications:JSON.parse(row.notifications),
   ...(row.communication?{communication:JSON.parse(row.communication)}:{}),
  });
  const entry=slimQueueAccount({id:row.user_id,name:row.name,revision:row.revision,updatedAt:row.updated_at,state},selected.get(row.user_id)!);
  const requests=JSON.parse(row.requests) as Record<string,OperatorQueueRequest>;
  const telegramByOrder=Object.fromEntries(Object.entries(JSON.parse(row.telegram??'{}') as Record<string,string>)
   .filter(([,name])=>telegramPublicProfile(name)));
  return {...entry,...(Object.keys(requests).length?{requests}:{}),...(allowTelegram?{telegramByOrder}:{})};
 });
}

const tabChecks={all:'1',active:'active',attention:'attention',done:'done',refunds:'refunds'};
/** Fetch one keyset page. Global counts and the total matching the query come from that same SQLite snapshot. */
export async function operatorQueue(db:QueueDb,query:OperatorQueueQuery):Promise<OperatorQueueResponse>{
 const limit=Math.min(operatorQueueMaxPageSize,Math.max(1,Math.floor(query.limit??operatorQueuePageSize)||operatorQueuePageSize));
 const search=queueSearch(query),after=parseQueueCursor(query.cursor);
 const task=!query.order&&query.task?taskChecks[query.task]:undefined;
 const oldest=query.sort==='oldest';
 const direction=oldest?'ASC':'DESC';
 const params=[...search.params];
 let matching=query.order?'id=?':`(${tabChecks[query.tab]??'active'}) AND matches_search AND matches_task`;
 if(query.order)params.push(query.order);
 if(!query.order&&query.stage!==undefined){matching+=' AND stage=?';params.push(query.stage)}
 const cursor=after?`WHERE (created_at,account_id,id)${oldest?'>':'<'}(?,?,?)`:'';
 if(after)params.push(after.createdAt,after.accountId,after.id);
 params.push(limit+1);
 const {results:[summary]}=await db.prepare(`${queueFacts(search,task)},
  matching AS MATERIALIZED (
   SELECT account_id,id,batch_id,created_at FROM order_facts WHERE ${matching}
  ),
  page AS (
   SELECT * FROM matching ${cursor} ORDER BY created_at ${direction},account_id ${direction},id ${direction} LIMIT ?
  )
  SELECT ${countsSql},(SELECT COUNT(*) FROM matching) AS total,
   (SELECT json_group_array(json_object('id',id,'accountId',account_id,'createdAt',created_at,'batchId',batch_id)) FROM page) AS page_json
  FROM order_facts`).bind(...params).all<OperatorQueueCounts&{total:number;page_json:string}>();
 const keys=JSON.parse(summary.page_json) as PageItem[],page=keys.slice(0,limit);
 const accounts=await pageAccounts(db,page,query.allowTelegram);
 return {
  accounts,orderIds:page.map(item=>item.id),counts:countFields(summary),total:summary.total,
  nextCursor:keys.length>limit?queueCursor(page[page.length-1]):null,
 };
}

/** Counts only, without selecting customer contacts, order values or a page. */
export async function operatorQueueCounts(db:QueueDb){
 const {results:[counts]}=await db.prepare(`${queueFacts()} SELECT ${countsSql} FROM order_facts`).all<OperatorQueueCounts>();
 return countFields(counts);
}
