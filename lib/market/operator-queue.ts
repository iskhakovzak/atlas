// Order queue rules and the trimmed account sent to the browser by GET /api/operations?queue=1.
import {awaitsStoreShipping,blank,canConfirmCustomsDuty,deliveryAddressLine,isPaymentDueOnReceipt,orderNeedsOperatorAttention,parcelOrders,pendingExtraCharge,type Order,type State} from './domain.ts';

export const operatorQueueTabs=['active','attention','done','refunds'] as const;
export type OperatorQueueTab=typeof operatorQueueTabs[number];
export const operatorQueueTasks=['new','prepayment','tracking','pickup'] as const;
export type OperatorQueueTask=typeof operatorQueueTasks[number];
export const operatorQueuePageSize=50,operatorQueueMaxPageSize=100;
export type OperatorQueueCounts={active:number;attention:number;done:number;refunds:number;weighing:number};

/** Atlas internal-balance credit recorded for an order (refund tab). */
export const orderCredit=(entries:State['entries'],orderId:string)=>entries.reduce((total,entry)=>entry.orderId===orderId&&entry.credit==='customer-credit'?total+entry.amount:total,0);

/** The tabs (and the "awaiting weighing" figure) an order counts in. `credit` is its customer credit. */
export function queueTabsOf(order:Order,credit:number){
 return {
  active:!order.cancelled&&order.status<5,
  attention:orderNeedsOperatorAttention(order),
  done:(order.cancelled||order.status===5)&&(!order.issueCase||order.issueCase.status==='resolved')&&!(order.claims??[]).some((claim)=>claim.status==='submitted'),
  refunds:order.cancelled||order.payment?.status==='refunded'||credit>0,
  weighing:!order.cancelled&&order.status===2,
 };
}

/** Orders in work and orders that need the operator across full accounts, by the rules of the /operations tabs. */
export function queueTabTotals(accounts:readonly {state:Pick<State,'orders'|'entries'>}[]){
 let active=0,attention=0;
 for(const account of accounts)for(const order of account.state.orders){
  const tabs=queueTabsOf(order,orderCredit(account.state.entries,order.id));
  if(tabs.active)active++;
  if(tabs.attention)attention++;
 }
 return {active,attention};
}

/** The operator's own moves (`yours`) and the ones that wait for the customer (`waiting`), as the queue row names them. */
export type OperatorStepKey='decision'|'payment'|'receiptPayment'|'weighTogether'|'problem'|'storeShipping'|'buyout'|'receive'|'inspect'|'service'|'weigh'|'tracking'|'ship'|'toCustoms'|'toTashkent'|'customs'|'deliver';
export type OperatorNextStep={kind:'yours'|'waiting';key:OperatorStepKey;leadId?:string};
/**
 * Whose move an order waits for and which one: the same checks, in the same order, as the operator's main button
 * (app/order-workspace.tsx) and advanceOrder / readyToWeigh in domain.ts — no rules of its own. `weighLeadId` is the
 * order a store parcel is weighed from (order-workspace weighLead). Null when nothing is left to do.
 */
export function operatorNextStep(order:Order,opts:{weighLeadId?:string;receiptPaymentReady?:boolean}={}):OperatorNextStep|null{
 const issueOpen=Boolean(order.issueCase&&order.issueCase.status!=='resolved'),claimOpen=(order.claims??[]).some(claim=>claim.status==='submitted');
 if(order.cancelled)return issueOpen?{kind:'yours',key:'problem'}:null;
 if(order.status>=5){
  if(issueOpen||claimOpen)return {kind:'yours',key:'problem'};
  // Delivered before its duty was settled (older orders): the card still shows "Подтвердить пошлину", so it is the operator's move.
  return canConfirmCustomsDuty(order)?{kind:'yours',key:'customs'}:null;
 }
 const services=order.warehouseServiceRequests??[];
 if(
  (order.settlement?.extra&&!order.extraApproved)||
  (order.storeShippingSettlement?.extra&&!order.storeShippingExtraApproved)||
  (order.customsSettlement?.extra&&!order.customsExtraApproved)||
  (order.changeRequests??[]).some(request=>request.status==='pending')||
  pendingExtraCharge(order)
 )return {kind:'waiting',key:'decision'};
 // A damaged or wrong item stays the operator's until the customer approved a substitution for it (readyToWeigh).
 const inspection=order.warehouseInspection;
 const inspectionSettled=!!inspection&&(order.changeRequests??[]).some(request=>request.status==='approved'&&request.createdAt>=inspection.inspectedAt&&request.kind==='substitution'&&request.resolvesWarehouseIssue===true&&!!request.proposedValue?.trim());
 if(issueOpen||claimOpen||(inspection&&inspection.condition!=='ok'&&!inspectionSettled))return {kind:'yours',key:'problem'};
 if(order.status===0){
  if(order.payment?.status==='pending'&&!isPaymentDueOnReceipt(order))return {kind:'waiting',key:'payment'};
  if(awaitsStoreShipping(order))return {kind:'yours',key:'storeShipping'};
  return {kind:'yours',key:'buyout'};
 }
 if(order.status===1)return {kind:'yours',key:'receive'};
 if(order.status===2){
  if(!order.warehouseInspection)return {kind:'yours',key:'inspect'};
  // A quoted service waits for the customer's answer; a requested or approved one is the warehouse's to do.
  if(services.some(request=>request.status==='quoted'))return {kind:'waiting',key:'decision'};
  if(services.some(request=>request.status==='requested'||request.status==='approved'))return {kind:'yours',key:'service'};
  if(opts.weighLeadId&&opts.weighLeadId!==order.id)return {kind:'waiting',key:'weighTogether',leadId:opts.weighLeadId};
  return {kind:'yours',key:'weigh'};
 }
 if(order.status===3)return order.parcel?{kind:'yours',key:'ship'}:{kind:'yours',key:'tracking'};
 // On its way: the operator marks "Таможня", then "В Ташкенте" by hand (domain.ts advanceTransit, 1 November 2026).
 if(!order.transitStage)return {kind:'yours',key:'toCustoms'};
 // "В Ташкенте" is a physical mark and is never held back; the duty is checked only before "Доставлен" (domain.ts advanceOrder).
 if(order.transitStage==='customs')return {kind:'yours',key:'toTashkent'};
 // Atlas pays customs for this order: the duty customs charged is entered before the order is marked delivered.
 if(canConfirmCustomsDuty(order))return {kind:'yours',key:'customs'};
 if(isPaymentDueOnReceipt(order))return {kind:opts.receiptPaymentReady===false?'waiting':'yours',key:'receiptPayment'};
 if(order.payment&&order.payment.status!=='paid')return {kind:'waiting',key:'payment'};
 return {kind:'yours',key:'deliver'};
}
/** Whole days since the last event of the order (its history), or since it was placed. */
export const orderIdleDays=(order:Pick<Order,'history'|'createdAt'>,now:number)=>Math.max(0,Math.floor((now-(order.history.at(-1)?.at??order.createdAt))/86400000));
/** Days an operator step may wait before the queue marks it overdue: a problem or a decision the next day, a buyout
 *  after two, a store's own shipping to the warehouse after a week (stores take 3–7 days), anything else after three. */
export function operatorStepOverdue(key:OperatorStepKey,idleDays:number){
 const limit=key==='problem'||key==='decision'?1:key==='buyout'?2:key==='storeShipping'?7:3;
 return idleDays>=limit;
}

export type QueueSearchFields={
 id:string;batchId?:string;productName?:string;brand?:string;variant?:string;
 accountName?:string;accountId?:string;profileEmail?:string;profilePhone?:string;launchPhone?:string;
 recipient?:string;recipientPhone?:string;address?:string;trackingNumber?:string;
};
export function queueSearchFields(order:Order,account?:{id:string;name:string;state:Pick<State,'communication'|'launchContact'>}):QueueSearchFields{
 return {
  id:order.id,batchId:order.batchId,productName:order.product.name,brand:order.product.brand,variant:order.variant,
  accountName:account?.name,accountId:account?.id,profileEmail:account?.state.communication.email,
  profilePhone:account?.state.communication.phone,launchPhone:account?.state.launchContact?.phone,
  recipient:order.delivery?.recipient,recipientPhone:order.delivery?.phone,
  address:order.delivery?deliveryAddressLine(order.delivery):undefined,trackingNumber:order.parcel?.trackingNumber,
 };
}
/** Phone matches apply to each number separately and only to phone-shaped queries. */
export function queuePhoneDigits(query:string){
 const digits=query.replace(/\D/g,'');
 return digits.length>=4&&/^[+\d\s().-]+$/.test(query)?digits:undefined;
}
/** Order and tracking numbers, product, customer and recipient details. */
export function queueMatches(fields:QueueSearchFields,query:string){
 const needle=query.trim().toLocaleLowerCase();
 if(!needle)return true;
 const digits=queuePhoneDigits(needle);
 return Object.values(fields).some(field=>field?.toLocaleLowerCase().includes(needle))||
  Boolean(digits&&[fields.profilePhone,fields.launchPhone,fields.recipientPhone].some(phone=>phone?.replace(/\D/g,'').includes(digits)));
}

export type OperatorQueueRequest={id:string;confirmedAt:number|null;operatorConfirmedAt:number|null};
/** One account as the queue sends it: only the listed orders (with their store-parcel siblings) and what they need. */
export type OperatorQueueAccount={id:string;name:string;revision:number;updatedAt:number;state:State;telegramByOrder?:Record<string,string>;requests?:Record<string,OperatorQueueRequest>};
export type OperatorQueueResponse={
 accounts:OperatorQueueAccount[];
 /** The page, newest first; each id is an order of one of `accounts`. */
 orderIds:string[];
 counts:OperatorQueueCounts;
 /** Orders matching tab and search in total; the page holds at most `limit` of them. */
 total:number;
 nextCursor:string|null;
};
/**
 * Keeps from a full account only what the operator screen reads for `orderIds`: those orders and the other orders
 * of their store parcel (one weighing settles the parcel), their balance entries and notifications, contacts.
 */
export function slimQueueAccount(account:{id:string;name:string;revision:number;updatedAt:number;state:State},orderIds:ReadonlySet<string>):OperatorQueueAccount{
 const listed=account.state.orders.filter(order=>orderIds.has(order.id));
 const keep=new Set(listed.flatMap(order=>parcelOrders(account.state,order).map(item=>item.id)));
 const pendingBatches=new Set(listed.filter(order=>order.status===0 ||
   (order.manualCheckout&&!order.cancelled&&order.payment?.status==='pending')).map(order=>order.batchId).filter(Boolean));
 // Removal and receipt eligibility use the whole checkout, including cancelled siblings.
 for(const order of account.state.orders)if(order.batchId&&pendingBatches.has(order.batchId))keep.add(order.id);
 for(const order of listed)keep.add(order.id);
 const orders=account.state.orders.filter(order=>keep.has(order.id));
 const related=(orderId?:string)=>!!orderId&&keep.has(orderId);
 return {id:account.id,name:account.name,revision:account.revision,updatedAt:account.updatedAt,state:{...blank(),orders,entries:account.state.entries.filter(entry=>related(entry.orderId)),notifications:account.state.notifications.filter(notification=>related(notification.orderId)),communication:account.state.communication}};
}

/** Cursor of the page after `order`: newest first, ties by account and order id. */
export const queueCursor=(item:{createdAt:number;accountId:string;id:string})=>`${item.createdAt}:${encodeURIComponent(item.accountId)}:${encodeURIComponent(item.id)}`;
export function parseQueueCursor(value:string|null|undefined){
 const [at,account,id,...rest]=(value??'').split(':');
 const createdAt=Number(at);
 if(!at||!Number.isFinite(createdAt)||createdAt<0||!account||!id||rest.length)return null;
 try{return {createdAt,accountId:decodeURIComponent(account),id:decodeURIComponent(id)}}catch{return null}
}
/** Newest first; equal times by account id, then order id (descending), so pages never overlap. */
export function queueOrder(a:{createdAt:number;accountId:string;id:string},b:{createdAt:number;accountId:string;id:string}){
 return b.createdAt-a.createdAt||(a.accountId<b.accountId?1:a.accountId>b.accountId?-1:0)||(a.id<b.id?1:a.id>b.id?-1:0);
}
/**
 * One account seen twice (two pages, or a page and a link): the newer copy wins for revision and for every order,
 * entry and notification it holds; the rest of the older copy stays.
 */
export function mergeQueueAccount(older:OperatorQueueAccount,newer:OperatorQueueAccount):OperatorQueueAccount{
 const union=<T extends {id:string}>(a:T[],b:T[])=>{const ids=new Set(b.map(item=>item.id));return [...a.filter(item=>!ids.has(item.id)),...b]};
 const requests=older.requests||newer.requests?{...older.requests,...newer.requests}:undefined;
 // Replace contacts for every refreshed order, including a handle that has disappeared.
 const telegramByOrder={...older.telegramByOrder};
 for(const order of newer.state.orders)delete telegramByOrder[order.id];
 return {...newer,...(newer.telegramByOrder?{telegramByOrder:{...telegramByOrder,...newer.telegramByOrder}}:{}),...(requests?{requests}:{}),state:{...newer.state,orders:union(older.state.orders,newer.state.orders),entries:union(older.state.entries,newer.state.entries),notifications:union(older.state.notifications,newer.state.notifications)}};
}
/** Merges accounts of a new response into the loaded ones. */
export function mergeQueueAccounts(loaded:OperatorQueueAccount[],incoming:OperatorQueueAccount[]){
 const byId=new Map(loaded.map(account=>[account.id,account]));
 for(const account of incoming){const current=byId.get(account.id);byId.set(account.id,current?mergeQueueAccount(current,account):account)}
 return [...byId.values()];
}
