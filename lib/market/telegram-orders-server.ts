import {env} from 'cloudflare:workers';
import {telegramConsentSubject} from '../auth/server';
import {verifiedTelegramProfile} from '../auth/telegram-contact';
import {orderSchema, type Order} from './domain.ts';
import {database} from './server';

export type TelegramOrder = {order:Order; confirmedAt:number|null; operatorConfirmedAt:number|null};
export type TelegramRequest = {
  id:string; account_id:string; batch_id:string; order_id:string; created_at:number;
  confirmed_at:number|null; operator_confirmed_at:number|null; telegram_subject:string|null;
};

export async function telegramOperatorSubject() {
  const email=env.ATLAS_OPERATOR_EMAIL?.trim().toLowerCase();
  if (!email) return null;
  const emailSubject='email:'+email;
  const link=await database().prepare('SELECT user_id FROM market_auth_links WHERE subject=?').bind(emailSubject).first<{user_id:string}>();
  return telegramConsentSubject(link?.user_id??emailSubject);
}

type OrderRow={data:string;confirmed_at:number|null;operator_confirmed_at:number|null};
function decodeOrder(row:OrderRow):TelegramOrder[] {
  const parsed=orderSchema.safeParse(JSON.parse(row.data));
  return parsed.success ? [{order:parsed.data,confirmedAt:row.confirmed_at,operatorConfirmedAt:row.operator_confirmed_at}] : [];
}

// A checkout contact proof is tied to one batch and one saved phone. Detaching a sign-in
// link does not turn its former holder into the owner of all orders confirmed by that chat.
const customerOrdersSql=`WITH link AS (SELECT user_id FROM market_auth_links WHERE subject=?),
  allowed AS (
    SELECT COALESCE((SELECT user_id FROM link),?) AS account_id, NULL AS batch_id
    UNION ALL
    SELECT r.account_id,r.batch_id FROM market_order_requests r JOIN market_accounts a ON a.user_id=r.account_id
    WHERE r.telegram_subject=? AND r.confirmed_at IS NOT NULL
      AND r.contact_proof_at=COALESCE(json_extract(a.state,'$.launchContact.savedAt'),0)
      AND NOT EXISTS (SELECT 1 FROM market_auth_links t WHERE t.user_id=r.account_id AND t.subject LIKE 'tg:%')
      AND NOT EXISTS (SELECT 1 FROM link) AND r.account_id NOT LIKE 'tg:%'
  )
  SELECT item.value AS data, r.confirmed_at, r.operator_confirmed_at
  FROM allowed JOIN market_accounts a ON a.user_id=allowed.account_id
  JOIN json_each(a.state,'$.orders') item
  LEFT JOIN market_order_requests r ON r.account_id=a.user_id AND r.batch_id=json_extract(item.value,'$.batchId')
  WHERE (allowed.batch_id IS NULL OR allowed.batch_id=r.batch_id)`;

export async function customerOrders(subject:string,offset:number,limit:number) {
  const rows=await database().prepare(customerOrdersSql+`
    ORDER BY json_extract(item.value,'$.createdAt') DESC,json_extract(item.value,'$.id') DESC LIMIT ? OFFSET ?`)
    .bind(subject,subject,subject,limit,offset).all<OrderRow>();
  return rows.results.flatMap(decodeOrder);
}

export async function customerOrder(subject:string,id:string) {
  const row=await database().prepare(customerOrdersSql+" AND json_extract(item.value,'$.id')=? LIMIT 1")
    .bind(subject,subject,subject,id).first<OrderRow>();
  return row ? decodeOrder(row)[0]??null : null;
}

export async function telegramRequests(offset:number,limit:number) {
  return (await database().prepare('SELECT * FROM market_order_requests ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?')
    .bind(limit,offset).all<TelegramRequest>()).results;
}

const activeManualBatchSql=`EXISTS (
  SELECT 1 FROM market_accounts a,json_each(a.state,'$.orders') item
  WHERE a.user_id=market_order_requests.account_id
    AND json_extract(item.value,'$.batchId')=market_order_requests.batch_id
    AND json_extract(item.value,'$.manualCheckout')=1
    AND COALESCE(json_extract(item.value,'$.cancelled'),0)=0
)`;

/** Requests the customer still has active that the operator has not confirmed yet (the operator's digest). */
export async function pendingOperatorRequests() {
  const row=await database().prepare(`SELECT COUNT(*) AS count FROM market_order_requests
    WHERE operator_confirmed_at IS NULL AND ${activeManualBatchSql}`).first<{count:number}>();
  return row?.count??0;
}

export async function confirmOperatorOrder(subject:string,id:string,now=Date.now()) {
  if (subject!==await telegramOperatorSubject()) return null;
  const db=database();
  const updated=await db.prepare(`UPDATE market_order_requests SET operator_confirmed_at=?
    WHERE id=? AND operator_confirmed_at IS NULL AND ${activeManualBatchSql} RETURNING *`)
    .bind(now,id).first<TelegramRequest>();
  return updated??db.prepare(`SELECT * FROM market_order_requests WHERE id=? AND operator_confirmed_at IS NOT NULL AND ${activeManualBatchSql}`)
    .bind(id).first<TelegramRequest>();
}

export async function confirmedOrderChat(request:TelegramRequest) {
  const subject=request.telegram_subject;
  if (!subject || request.confirmed_at===null || !await customerOrder(subject,request.order_id)) return null;
  return subject;
}

export async function orderChatContact(request:TelegramRequest) {
  const confirmed=await confirmedOrderChat(request);
  const subject=confirmed??await telegramConsentSubject(request.account_id);
  if (!subject) return null;
  const profile=await verifiedTelegramProfile(database(),subject);
  return {subject,confirmed:Boolean(confirmed),profile};
}

export const orderAcceptanceJob=(requestId:string)=>'approved:'+requestId;

export function telegramRequestRecord(id:string) {
  return database().prepare(`SELECT *,${activeManualBatchSql} AS active FROM market_order_requests WHERE id=?`)
    .bind(id).first<TelegramRequest&{active:number}>();
}

export async function telegramRequest(id:string,limit:number) {
  const db=database(), request=await telegramRequestRecord(id);
  if (!request) return null;
  const rows=await db.prepare(`SELECT item.value AS data,? AS confirmed_at,? AS operator_confirmed_at
    FROM market_accounts a,json_each(a.state,'$.orders') item
    WHERE a.user_id=? AND json_extract(item.value,'$.batchId')=? ORDER BY item.key LIMIT ?`)
    .bind(request.confirmed_at,request.operator_confirmed_at,request.account_id,request.batch_id,limit).all<OrderRow>();
  return {request,orders:rows.results.flatMap(decodeOrder)};
}
