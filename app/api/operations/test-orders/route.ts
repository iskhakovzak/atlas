import { z } from 'zod';
import { parseState, type State } from '@/lib/market/domain';
import { canArchiveTestOrders, mergeTestOrders, splitTestOrders, testOrderGroup, testOrderPayload } from '@/lib/market/test-orders';
import { accessFor, database, failure, HttpError, identity, json, operator, requestJson, sameOrigin, storedAccount } from '@/lib/market/server';

const revision = z.number().int().nonnegative();
// `accountId`: the customer whose order leaves the queue (10.12.2026: a customer who wrote to cancel an unpaid order);
// without it, the operator's own test order as before. Only orders with no money recorded can be removed this way.
const accountId = z.string().min(1).max(200);
const input = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('archive'),orderId:z.string().min(1).max(120),revision,confirm:z.literal(true),accountId:accountId.optional()}),
  z.object({kind:z.literal('restore'),id:z.string().uuid(),revision,accountId:accountId.optional()}),
]);
const archivePrefix = 'test-order-archive:';
const prefix = (userId: string) => archivePrefix + encodeURIComponent(userId) + ':';
type Account = Awaited<ReturnType<typeof storedAccount>>;
type Actor = Awaited<ReturnType<typeof identity>>;

async function primaryOperator() {
  const user = await identity();
  const access = await accessFor(user);
  if (!access.operator || !operator(user.email)) throw new HttpError(403,'err_50');
  return user;
}

async function archiveSummary(account: Account) {
  // Removed orders of every account, newest first: the operator's own tests and customers' unpaid orders.
  const {results} = await database()
    .prepare('SELECT key,value,updated_at FROM market_settings WHERE substr(key,1,?)=? ORDER BY updated_at DESC,key DESC LIMIT 200')
    .bind(archivePrefix.length,archivePrefix).all<{key:string;value:string;updated_at:number}>();
  const groups = new Map<string,ReturnType<typeof testOrderGroup>>();
  for (const order of account.state.orders) {
    const key = order.batchId ? 'batch:' + order.batchId : 'line:' + order.id;
    const group = groups.get(key);
    if (group) group.push(order);
    else groups.set(key,[order]);
  }
  const eligible = Object.fromEntries([...groups.values()].filter(group => canArchiveTestOrders(account.state,group))
    .flatMap(group => group.map(order => [order.id,group.length])));
  const archived = results.flatMap(row => {
    const [owner, id] = row.key.slice(archivePrefix.length).split(':');
    let ownerId: string;
    try { ownerId = decodeURIComponent(owner ?? ''); } catch { return []; }
    if (!ownerId || !id) return [];
    const payload = testOrderPayload.safeParse(JSON.parse(row.value));
    if (!payload.success) return [];
    return [{id, accountId:ownerId, own:ownerId === account.id, archivedAt:row.updated_at,
      orders:payload.data.orders.map(order => ({id:order.id,name:order.product.name,recipient:order.delivery?.recipient}))}];
  });
  return {revision:account.revision,eligible,archived};
}

function serializedAccount(state: State) {
  const raw = JSON.stringify(state);
  if (raw.length > 1_000_000) throw new HttpError(413,'err_3');
  parseState(raw);
  return raw;
}

function auditArchive(user: Actor, action: string, key: string, ids: string[], at: number) {
  return database().prepare(`INSERT INTO market_audit_events (id,actor_id,actor_email,action,entity_type,entity_id,details,created_at)
    SELECT ?,?,?,?,'order',?,?,? WHERE changes()=1`)
    .bind(crypto.randomUUID(),user.userId,user.email.toLowerCase(),action,key,JSON.stringify({orderIds:ids}),at);
}

async function archive(account: Account,user: Actor,orderId: string) {
  const order = account.state.orders.find(line => line.id === orderId);
  if (!order) throw new HttpError(404,'err_6');
  const group = testOrderGroup(account.state,order);
  if (!canArchiveTestOrders(account.state,group)) throw new HttpError(409,'err_105');
  // A customer's request leaves only when no money was recorded for it at all: a paid one is cancelled instead
  // ("operator-cancel"), so the payment and its return stay in the customer's account.
  if (account.id !== user.userId) {
    const ids = new Set(group.map(line => line.id));
    if (group.some(line => line.payment?.status === 'paid' || line.balanceUsed > 0 || line.cancelled)
      || account.state.entries.some(entry => entry.orderId && ids.has(entry.orderId))) throw new HttpError(409,'err_105');
  }
  const {payload,next} = splitTestOrders(account.state,group);
  const id = crypto.randomUUID(), key = prefix(account.id)+id, now = Date.now(), db = database();
  // Keep the financial projection and documents for audit. Only the account's working order and notices move.
  const [saved] = await db.batch([
    db.prepare('UPDATE market_accounts SET state=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=?')
      .bind(serializedAccount(next),now,account.id,account.revision),
    db.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) SELECT ?,?,?,? WHERE changes()=1')
      .bind(key,JSON.stringify(payload),now,user.userId),
    auditArchive(user,account.id === user.userId ? 'order.test-archive' : 'order.archive',id,group.map(line => line.id),now),
  ]);
  if (saved.meta.changes !== 1) throw new HttpError(409,'err_4');
}

async function restore(account: Account,user: Actor,id: string) {
  const key = prefix(account.id)+id, db = database();
  const row = await db.prepare('SELECT value FROM market_settings WHERE key=?').bind(key).first<{value:string}>();
  if (!row) throw new HttpError(404,'err_6');
  const payload = testOrderPayload.parse(JSON.parse(row.value));
  const next = mergeTestOrders(account.state,payload);
  if (!next) throw new HttpError(409,'err_4');
  const now = Date.now();
  const [saved] = await db.batch([
    db.prepare(`UPDATE market_accounts SET state=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=?
      AND EXISTS (SELECT 1 FROM market_settings WHERE key=?)`)
      .bind(serializedAccount(next),now,account.id,account.revision,key),
    db.prepare('DELETE FROM market_settings WHERE key=? AND changes()=1').bind(key),
    auditArchive(user,account.id === user.userId ? 'order.test-restore' : 'order.restore',id,payload.orders.map(line => line.id),now),
  ]);
  if (saved.meta.changes !== 1) throw new HttpError(409,'err_4');
}

export async function GET(request: Request) {
  try {
    const user = await primaryOperator();
    return json(await archiveSummary(await storedAccount(user.userId)));
  } catch (error) { return failure(error,request); }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await primaryOperator();
    const parsed = input.safeParse(await requestJson(request,4096));
    if (!parsed.success) throw new HttpError(400,'err_16');
    const action = parsed.data, account = await storedAccount(action.accountId ?? user.userId);
    // A customer's restore reads that account now (the screen does not hold its revision); the merge refuses a
    // conflict (err_4) instead of overwriting. The operator's own account keeps the revision check.
    if ((action.kind === 'archive' || !action.accountId) && action.revision !== account.revision) throw new HttpError(409,'err_4');
    if (action.kind === 'archive') await archive(account,user,action.orderId);
    else await restore(account,user,action.id);
    return json(await archiveSummary(await storedAccount(user.userId)));
  } catch (error) { return failure(error,request); }
}
