import { z } from 'zod';
import { parseState, type State } from '@/lib/market/domain';
import { canArchiveTestOrders, mergeTestOrders, splitTestOrders, testOrderGroup, testOrderPayload } from '@/lib/market/test-orders';
import { accessFor, database, failure, HttpError, identity, json, operator, requestJson, sameOrigin, storedAccount } from '@/lib/market/server';

const revision = z.number().int().nonnegative();
const input = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('archive'),orderId:z.string().min(1).max(120),revision,confirm:z.literal(true)}),
  z.object({kind:z.literal('restore'),id:z.string().uuid(),revision}),
]);
const prefix = (userId: string) => 'test-order-archive:' + encodeURIComponent(userId) + ':';
type Account = Awaited<ReturnType<typeof storedAccount>>;
type Actor = Awaited<ReturnType<typeof identity>>;

async function primaryOperator() {
  const user = await identity();
  const access = await accessFor(user);
  if (!access.operator || !operator(user.email)) throw new HttpError(403,'err_50');
  return user;
}

async function archiveSummary(account: Account) {
  const parent = prefix(account.id);
  const {results} = await database()
    .prepare('SELECT key,value,updated_at FROM market_settings WHERE substr(key,1,?)=? ORDER BY updated_at DESC,key DESC')
    .bind(parent.length,parent).all<{key:string;value:string;updated_at:number}>();
  const groups = new Map<string,ReturnType<typeof testOrderGroup>>();
  for (const order of account.state.orders) {
    const key = order.batchId ? 'batch:' + order.batchId : 'line:' + order.id;
    const group = groups.get(key);
    if (group) group.push(order);
    else groups.set(key,[order]);
  }
  const eligible = Object.fromEntries([...groups.values()].filter(group => canArchiveTestOrders(account.state,group))
    .flatMap(group => group.map(order => [order.id,group.length])));
  const archived = results.map(row => ({
    id:row.key.slice(parent.length), archivedAt:row.updated_at,
    orders:testOrderPayload.parse(JSON.parse(row.value)).orders.map(order => ({id:order.id,name:order.product.name})),
  }));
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
  const {payload,next} = splitTestOrders(account.state,group);
  const id = crypto.randomUUID(), key = prefix(user.userId)+id, now = Date.now(), db = database();
  // Keep the financial projection and documents for audit. Only the account's working order and notices move.
  const [saved] = await db.batch([
    db.prepare('UPDATE market_accounts SET state=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=?')
      .bind(serializedAccount(next),now,account.id,account.revision),
    db.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) SELECT ?,?,?,? WHERE changes()=1')
      .bind(key,JSON.stringify(payload),now,user.userId),
    auditArchive(user,'order.test-archive',id,group.map(line => line.id),now),
  ]);
  if (saved.meta.changes !== 1) throw new HttpError(409,'err_4');
}

async function restore(account: Account,user: Actor,id: string) {
  const key = prefix(user.userId)+id, db = database();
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
    auditArchive(user,'order.test-restore',id,payload.orders.map(line => line.id),now),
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
    const action = parsed.data, account = await storedAccount(user.userId);
    if (action.revision !== account.revision) throw new HttpError(409,'err_4');
    if (action.kind === 'archive') await archive(account,user,action.orderId);
    else await restore(account,user,action.id);
    return json(await archiveSummary(await storedAccount(user.userId)));
  } catch (error) { return failure(error,request); }
}
