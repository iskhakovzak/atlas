import {env} from 'cloudflare:workers';
import {telegramConsentSubject} from '../auth/server';
import {orderSchema, type Order} from './domain.ts';
import {database} from './server';

export type TelegramOrder = {order:Order; confirmedAt:number|null};
export type TelegramRequest = {
  id:string; account_id:string; batch_id:string; order_id:string; created_at:number;
  confirmed_at:number|null; telegram_subject:string|null;
};

export async function telegramOperatorSubject() {
  const email=env.ATLAS_OPERATOR_EMAIL?.trim().toLowerCase();
  if (!email) return null;
  const emailSubject='email:'+email;
  const link=await database().prepare('SELECT user_id FROM market_auth_links WHERE subject=?').bind(emailSubject).first<{user_id:string}>();
  return telegramConsentSubject(link?.user_id??emailSubject);
}

type OrderRow={data:string;confirmed_at:number|null};
function decodeOrder(row:OrderRow):TelegramOrder[] {
  const parsed=orderSchema.safeParse(JSON.parse(row.data));
  return parsed.success ? [{order:parsed.data,confirmedAt:row.confirmed_at}] : [];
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
  SELECT item.value AS data, r.confirmed_at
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

export async function telegramRequest(id:string,limit:number) {
  const db=database();
  const request=await db.prepare('SELECT * FROM market_order_requests WHERE id=?').bind(id).first<TelegramRequest>();
  if (!request) return null;
  const rows=await db.prepare(`SELECT item.value AS data,? AS confirmed_at
    FROM market_accounts a,json_each(a.state,'$.orders') item
    WHERE a.user_id=? AND json_extract(item.value,'$.batchId')=? ORDER BY item.key LIMIT ?`)
    .bind(request.confirmed_at,request.account_id,request.batch_id,limit).all<OrderRow>();
  return {request,orders:rows.results.flatMap(decodeOrder)};
}
