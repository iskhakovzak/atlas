import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {products, blank, addToCart, cartSignature, checkoutCart as checkoutCore, confirmDemoPayment, advanceOrder, inspectWarehouseOrder, cancelOrder, saveDeliveryProfile, updateOrderIssueCase, parseState, setParcel, receiveOrder, requestExtraCharge, readyToWeigh, parcelStageOf, tariff} from '../lib/market/domain.ts';
import {customsVersion} from '../lib/market/world.ts';
import {operatorQueue, operatorQueueCounts} from '../lib/market/operator-queue-server.ts';
import {orderCredit, operatorNextStep, operatorStepOverdue, orderIdleDays, parseQueueCursor, queueTabTotals, queueCursor, queueMatches, queueOrder, queueSearchFields, queueTabsOf, slimQueueAccount} from '../lib/market/operator-queue.ts';
import {routeHarness} from './support/route-harness.mjs';

const checkout = (s, key, now) => checkoutCore(s, key, cartSignature(s.cart), false, now, customsVersion);
const storeItem = (id, extra = {}) => ({...products[0], id, name: 'Item ' + id, usd: 30, weight: 0.8, boxedWeight: 0.5, sourceUrl: 'https://shop.example.com/products/' + id, country: 'США', shippingKnown: true, sourceShippingUsd: 0, ...extra});
const profile = (recipient, phone) => ({recipient, phone, region: 'Ташкент', city: 'Самарканд', address: 'ул. Навои, 15', postalCode: '100000', comment: ''});

function memoryD1() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of fs.readdirSync(new URL('../drizzle/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort())
    for (const part of fs.readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8').split('--> statement-breakpoint')) if (part.trim()) sqlite.exec(part);
  const statement = (sql, args = []) => ({sql, args, bind: (...values) => statement(sql, values), all: async () => ({results: sqlite.prepare(sql).all(...args)})});
  return {sqlite, prepare: (sql) => statement(sql)};
}

// Three customers: a store parcel in the warehouse with a damaged item, a paid-then-cancelled order (credit), an
// open issue on a delivered-looking order, plain new orders, and a customer with a big unrelated history.
function seed(db = memoryD1()) {
  const accounts = [];
  let anna = saveDeliveryProfile(blank(), profile('Анна Каримова', '+998 90 123 45 67'), 'Дом');
  anna = addToCart(anna, storeItem('a'), 'US 9', 1000);
  anna = addToCart(anna, storeItem('b'), 'US 9', 1000);
  anna = checkout(anna, 'k1', 1001);
  const [a, b] = anna.orders.map((order) => order.id);
  for (const id of [a, b]) { anna = confirmDemoPayment(anna, id, 1100); anna = advanceOrder(anna, id, 0, 1200); anna = advanceOrder(anna, id, 1, 1300); }
  anna = inspectWarehouseOrder(anna, a, {condition: 'damaged', quantityReceived: 1, notes: 'Порван', services: [], packageGroup: ''}, 1400);
  anna = setParcel(anna, a, 'Fixture carrier', 'TRACK-FIXTURE-052', '', 1450);
  anna = {...anna, communication: {...anna.communication, phone: '+998 91 555 44 33'}};
  accounts.push({id: 'email:anna@x.uz', name: 'Анна', state: anna, revision: 7});

  let bob = saveDeliveryProfile(blank(), profile('Бобур Алиев', '+998 93 000 11 22'), 'Дом');
  bob = checkout(addToCart(bob, storeItem('c', {name: 'Синий рюкзак'}), 'US 9', 2000), 'k2', 2001);
  const c = bob.orders[0].id;
  bob = cancelOrder(confirmDemoPayment(bob, c, 2100), c, 2200);
  bob = checkout(addToCart(bob, storeItem('d'), 'US 9', 2300), 'k3', 2301);
  bob = updateOrderIssueCase(bob, bob.orders.find((order) => !order.cancelled).id, 'merchant', 'open', undefined, 2400);
  bob = checkout(addToCart(bob, storeItem('e'), 'US 9', 2500), 'k4', 2501);
  accounts.push({id: 'tg:42', name: 'Бобур', state: bob, revision: 3});

  let carl = blank();
  for (let index = 0; index < 6; index++) carl = checkout(addToCart(saveDeliveryProfile(carl, profile('Карл', '+998 97 777 66 55'), 'Дом'), storeItem('x' + index), 'US 9', 3000 + index * 10), 'kx' + index, 3001 + index * 10);
  carl = {...carl, favorites: Array.from({length: 300}, (_, index) => 'fav-' + index), supportTickets: []};
  accounts.push({id: 'phone:+998977776655', name: 'Карл', state: carl, revision: 1});
  for (const account of accounts) db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(account.id, account.name, JSON.stringify(account.state), account.revision, 1, 9);
  return {db, accounts};
}
const allOrders = (accounts) => accounts.flatMap((account) => account.state.orders.map((order) => ({account, order})));
const tabsFull = ({account, order}) => queueTabsOf(order, orderCredit(account.state.entries, order.id));

test('the SQL queue classifies every order exactly like the full order', async () => {
  const {db, accounts} = seed();
  const full = allOrders(accounts);
  const result=await operatorQueue(db,{tab:'all'});
  assert.equal(result.total,full.length);
  for (const tab of ['active','attention','done','refunds']) {
    const page=await operatorQueue(db,{tab});
    assert.deepEqual(new Set(page.orderIds),new Set(full.filter(item=>tabsFull(item)[tab]).map(item=>item.order.id)));
  }
  const counts = await operatorQueueCounts(db);
  assert.deepEqual(result.counts,counts);
  for (const key of ['active', 'attention', 'done', 'refunds', 'weighing']) assert.equal(counts[key], full.filter((item) => tabsFull(item)[key]).length, key);
  assert.ok(counts.attention >= 2 && counts.refunds >= 1 && counts.weighing >= 1);
});

test('pages of a tab are newest first, never overlap and together hold every matching order', async () => {
  const {db, accounts} = seed();
  for (const tab of ['active', 'attention', 'done', 'refunds']) {
    const expected = allOrders(accounts).filter((item) => tabsFull(item)[tab]).sort((x, y) => y.order.createdAt - x.order.createdAt);
    const seen = [];
    let cursor = null, guard = 0;
    do {
      const page = await operatorQueue(db, {tab, cursor, limit: 2});
      assert.equal(page.total, expected.length);
      assert.ok(page.orderIds.length <= 2);
      seen.push(...page.orderIds);
      cursor = page.nextCursor;
    } while (cursor && ++guard < 20);
    assert.deepEqual(new Set(seen).size, seen.length, tab);
    assert.deepEqual(seen.toSorted(), expected.map((item) => item.order.id).toSorted(), tab);
    const times = seen.map((id) => expected.find((item) => item.order.id === id).order.createdAt);
    assert.deepEqual(times, times.toSorted((x, y) => y - x), tab);
  }
});

test('a page carries trimmed accounts: listed orders and their parcel, related entries, revision for actions', async () => {
  const {db, accounts} = seed();
  const page = await operatorQueue(db, {tab: 'attention', q: 'Анна'});
  const anna = accounts[0];
  const damaged = anna.state.orders.find((order) => order.warehouseInspection?.condition === 'damaged');
  assert.deepEqual(page.orderIds, [damaged.id]);
  assert.equal(page.accounts.length, 1);
  const [sent] = page.accounts;
  assert.deepEqual([sent.id, sent.name, sent.revision], [anna.id, anna.name, anna.revision]);
  // The parcel sibling travels along (one weighing settles both); no cart, favorites or delivery profiles.
  assert.deepEqual(sent.state.orders.map((order) => order.id).toSorted(), anna.state.orders.map((order) => order.id).toSorted());
  assert.deepEqual(sent.state.cart, []);
  assert.deepEqual(sent.state.deliveryProfiles, []);
  assert.equal(sent.state.communication.phone, '+998 91 555 44 33');
  assert.ok(sent.state.entries.length > 0 && sent.state.entries.every((entry) => sent.state.orders.some((order) => order.id === entry.orderId)));
  // The same trimmed account as the pure helper builds from the full document (the client uses it after actions).
  const expected = slimQueueAccount({...anna, updatedAt: 9}, new Set(page.orderIds));
  assert.deepEqual(sent, JSON.parse(JSON.stringify(expected)));
  assert.deepEqual(parseState(JSON.stringify(sent.state)), sent.state);
});

test('search runs on the server: item, recipient, phone digits, order and tracking numbers; one order by link whatever its tab', async () => {
  const {db, accounts} = seed();
  const bob = accounts[1];
  const backpack = bob.state.orders.find((order) => order.product.name === 'Синий рюкзак');
  assert.deepEqual((await operatorQueue(db, {tab: 'refunds', q: 'рюкзак'})).orderIds, [backpack.id]);
  assert.deepEqual((await operatorQueue(db, {tab: 'active', q: 'рюкзак'})).orderIds, []);
  assert.equal((await operatorQueue(db, {tab: 'active', q: '7776655'})).total, 6);
  const a = accounts[0].state.orders.find((order) => order.parcel?.trackingNumber === 'TRACK-FIXTURE-052');
  assert.deepEqual((await operatorQueue(db, {tab: 'active', q: 'track-fixture-052'})).orderIds, [a.id]);
  assert.equal((await operatorQueue(db, {tab: 'active', q: 'Самарканд'})).total, (await operatorQueue(db, {tab: 'active'})).total);
  const byLink = await operatorQueue(db, {tab: 'active', order: backpack.id});
  assert.deepEqual(byLink.orderIds, [backpack.id]);
  assert.equal(byLink.accounts[0].id, bob.id);
  assert.equal(queueMatches(queueSearchFields(backpack, bob), backpack.id.toLowerCase()), true);
});

test('the page is far smaller than the full documents the old queue sent', async () => {
  const {db, accounts} = seed();
  const page = await operatorQueue(db, {tab: 'attention'});
  const old = JSON.stringify({accounts: accounts.map((account) => ({...account, updatedAt: 9}))}).length;
  assert.ok(JSON.stringify(page).length < old / 2, `${JSON.stringify(page).length} vs ${old}`);
});

test('queue cursor round-trips ids with separators', () => {
  const item = {createdAt: 5, accountId: 'email:a:b@x.uz', id: 'AT-1:2'};
  assert.deepEqual(parseQueueCursor(queueCursor(item)), item);
  assert.equal(parseQueueCursor('junk'), null);
  assert.equal(parseQueueCursor(''), null);
});

test('load more merges pages of one customer: newer copy wins, nothing is lost', async () => {
  const {db, accounts} = seed();
  const {mergeQueueAccounts} = await import('../lib/market/operator-queue.ts');
  const first = await operatorQueue(db, {tab: 'active', limit: 3});
  const second = await operatorQueue(db, {tab: 'active', limit: 3, cursor: first.nextCursor});
  const merged = mergeQueueAccounts(first.accounts, second.accounts);
  const ids = merged.flatMap((account) => account.state.orders.map((order) => order.id));
  for (const id of [...first.orderIds, ...second.orderIds]) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(merged.map((account) => account.id)).size, merged.length);
  const carl = merged.find((account) => account.id === accounts[2].id);
  assert.equal(carl.revision, accounts[2].revision);
});

// The queue row says whose move an order waits for (app/order-workspace.tsx): "yours" with a moving step exactly where
// the operator's main button can move the order on the server (advanceOrder, or weighing via readyToWeigh).
test('operatorNextStep: the operator step is shown exactly where the order can move on', () => {
  const moving = new Set(['buyout', 'receive', 'weigh', 'ship', 'toCustoms', 'toTashkent', 'deliver']);
  const canMove = (state, order) => {
    if (order.status === 2) return readyToWeigh(order);
    try { advanceOrder(state, order.id, parcelStageOf(order), 9000); return true; } catch { return false; }
  };
  const seen = [];
  const look = (state, id, expected) => {
    const order = state.orders.find((item) => item.id === id);
    const step = operatorNextStep(order);
    seen.push(step?.key ?? null);
    assert.deepEqual(step && {kind: step.kind, key: step.key}, expected, `${order.id} status ${order.status}`);
    if (!order.cancelled && order.status < 5) assert.equal(step.kind === 'yours' && moving.has(step.key), canMove(state, order), `${step.key} vs main button`);
  };
  let s = saveDeliveryProfile(blank(), profile('Анна Каримова', '+998 90 123 45 67'), 'Дом');
  s = checkout(addToCart(s, storeItem('p1'), 'US 9', 1000), 'p1', 1001);
  const id = s.orders[0].id;
  look(s, id, {kind: 'waiting', key: 'payment'});
  s = confirmDemoPayment(s, id, 1100);
  look(s, id, {kind: 'yours', key: 'buyout'});
  const withExtra = requestExtraCharge(s, id, 5, 'Цена в магазине выросла', 1150);
  look(withExtra, id, {kind: 'waiting', key: 'decision'});
  s = advanceOrder(s, id, 0, 1200);
  look(s, id, {kind: 'yours', key: 'receive'});
  s = advanceOrder(s, id, 1, 1300);
  look(s, id, {kind: 'yours', key: 'inspect'});
  const damaged = inspectWarehouseOrder(s, id, {condition: 'damaged', quantityReceived: 1, notes: 'Порван', services: [], packageGroup: ''}, 1400);
  look(damaged, id, {kind: 'yours', key: 'problem'});
  s = inspectWarehouseOrder(s, id, {condition: 'ok', quantityReceived: 1, notes: '', services: [], packageGroup: ''}, 1400);
  look(s, id, {kind: 'yours', key: 'weigh'});
  assert.deepEqual(operatorNextStep(s.orders[0], {weighLeadId: 'AT-LEAD'}), {kind: 'waiting', key: 'weighTogether', leadId: 'AT-LEAD'});
  s = receiveOrder(s, id, [0.3, 10, 10, 10], 1500);
  look(s, id, {kind: 'yours', key: 'tracking'});
  s = setParcel(s, id, 'DHL', 'TRK123', 'TAS-1', 1600);
  look(s, id, {kind: 'yours', key: 'ship'});
  s = advanceOrder(s, id, 3, 1700);
  // On its way: the operator marks "Таможня", then "В Ташкенте", then the delivery (1 November 2026).
  look(s, id, {kind: 'yours', key: 'toCustoms'});
  s = advanceOrder(s, id, 4, 1750);
  look(s, id, {kind: 'yours', key: 'toTashkent'});
  s = advanceOrder(s, id, 5, 1760);
  look(s, id, {kind: 'yours', key: 'deliver'});
  s = advanceOrder(s, id, 6, 1800);
  look(s, id, null);
  assert.deepEqual(seen, ['payment', 'buyout', 'decision', 'receive', 'inspect', 'problem', 'weigh', 'tracking', 'ship', 'toCustoms', 'toTashkent', 'deliver', null]);

  // A store charges its own shipping: confirming it comes before the buyout.
  let t = saveDeliveryProfile(blank(), profile('Бобур Алиев', '+998 93 000 11 22'), 'Дом');
  t = checkout(addToCart(t, storeItem('p2', {sourceShippingEstimated: true, sourceShippingUsd: 8}), 'US 9', 2000), 'p2', 2001);
  t = { ...t, orders: t.orders.map(order => ({ ...order, quote: { ...order.quote, storeShippingFixed: undefined, storeShippingHold: 8 * tariff.fx } })) };
  t = confirmDemoPayment(t, t.orders[0].id, 2100);
  look(t, t.orders[0].id, {kind: 'yours', key: 'storeShipping'});
  // A cancelled order is done, unless an issue is still open.
  const cancelled = cancelOrder(t, t.orders[0].id, 2200);
  assert.equal(operatorNextStep(cancelled.orders[0]), null);
  assert.deepEqual(operatorNextStep(updateOrderIssueCase(cancelled, cancelled.orders[0].id, 'merchant', 'open', undefined, 2300).orders[0]), {kind: 'yours', key: 'problem'});
});

test('operatorNextStep: a delivered order whose duty Atlas pays but never settled is the operator\'s customs step', () => {
  let s = saveDeliveryProfile(blank(), profile('Анна Каримова', '+998 90 123 45 67'), 'Дом');
  s = checkout(addToCart(s, storeItem('p3'), 'US 9', 1000), 'p3', 1001);
  const base = s.orders[0];
  // Older orders reached status 5 before the duty rule; the card still shows the "confirm duty" button.
  const paid = confirmDemoPayment(s, base.id, 1002).orders[0];
  const delivered = {...paid, status: 5, quote: {...base.quote, customsHelp: 4000, customsDuty: 120000}};
  assert.deepEqual(operatorNextStep(delivered), {kind: 'yours', key: 'customs'});
  // Settled duty, or no customs help at all: nothing left to do.
  assert.equal(operatorNextStep({...delivered, customsSettlement: {estimated: 120000, actual: 120000, actualUsd: 10, refund: 0, extra: 0, at: 2000}}), null);
  assert.equal(operatorNextStep({...base, status: 5}), null);
  assert.equal(operatorNextStep({...delivered, payment: base.payment}), null);
  // An open problem still comes first; a cancelled order never asks for the duty.
  assert.deepEqual(operatorNextStep(updateOrderIssueCase({...s, orders: [delivered]}, delivered.id, 'merchant', 'open', undefined, 2300).orders[0]), {kind: 'yours', key: 'problem'});
  assert.equal(operatorNextStep({...delivered, cancelled: true}), null);
});

test('orderIdleDays counts whole days since the last order event', () => {
  const order = {createdAt: 0, history: [{at: 1000}, {at: 86400000 * 2 + 1000}]};
  assert.equal(orderIdleDays(order, 86400000 * 2 + 1000), 0);
  assert.equal(orderIdleDays(order, 86400000 * 5), 2);
  assert.equal(orderIdleDays({createdAt: 0, history: []}, 86400000 * 3.5), 3);
  assert.equal(orderIdleDays({createdAt: 5000, history: []}, 0), 0);
});

test('queueTabTotals: the admin overview counts the same orders as the /operations tabs', async () => {
  const {db, accounts} = seed();
  const counts = await operatorQueueCounts(db);
  assert.deepEqual(queueTabTotals(accounts), {active: counts.active, attention: counts.attention});
  assert.deepEqual(queueTabTotals([]), {active: 0, attention: 0});
});

test('queue filters by the real transit stage before pagination and finds a request by its ID',async()=>{
 const {db,accounts}=seed();
 const account=accounts[2];
 const [clear,customs,tashkent]=account.state.orders;
 const batchId=customs.batchId;
 const orders=account.state.orders.map(item=>item.id===clear.id?{...item,status:4}:item.id===customs.id?{...item,status:4,transitStage:'customs'}:item.id===tashkent.id?{...item,status:4,transitStage:'tashkent'}:item);
 db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify({...account.state,orders}),account.id);
 const result=await operatorQueue(db,{tab:'active',stage:5,limit:1});
 assert.deepEqual(result.orderIds,[customs.id]);
 assert.equal(result.total,1);
 assert.equal(result.nextCursor,null);
 assert.ok(result.counts.active>result.total);
 assert.deepEqual((await operatorQueue(db,{tab:'active',q:batchId})).orderIds,[customs.id]);
});

test('operator payment review carries pending lines of the same request across different stores',async()=>{
 const {db,accounts}=seed();
 const account=accounts[2], [first,second,unrelated]=account.state.orders;
 const orders=[
  {...first,manualCheckout:true},
  {...second,batchId:first.batchId,manualCheckout:true,product:{...second.product,sourceUrl:'https://other.example.com/item'}},
  unrelated,
 ];
 db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify({...account.state,orders}),account.id);
 const page=await operatorQueue(db,{tab:'active',order:first.id});
 assert.deepEqual(page.orderIds,[first.id]);
 assert.deepEqual(new Set(page.accounts[0].state.orders.map(order=>order.id)),new Set([first.id,second.id]));
 const total=orders[0].payment.amount+orders[1].payment.amount;
 assert.equal(page.accounts[0].state.orders.reduce((sum,order)=>sum+order.payment.amount,0),total);
});

test('task queues separate intake, prepayment, tracking, and pickup from incompatible orders', async () => {
  const db = memoryD1();
  const accountId = 'email:queue-task-fixture@example.test';
  const saved = saveDeliveryProfile(blank(), profile('Тестовый получатель', '+998 97 000 10 01'), 'Дом');
  const base = checkout(addToCart(saved, storeItem('queue-tasks'), 'US 9', 1000), 'queue-tasks', 1001).orders[0];
  const paid = {...base.payment, status: 'paid'};
  const track = {id: 'parcel-queue-fixture', carrier: 'Test carrier', trackingNumber: 'TRACK-QUEUE-TEST', events: []};
  const order = (id, fields) => ({...base, id, batchId: 'queue-' + id, manualCheckout: true, ...fields});
  const intake = order('AT-NEW', {});
  const accepted = order('AT-ACCEPTED', {});
  const receipt = order('AT-RECEIPT', {payment: {...base.payment, onReceipt: true}});
  const waitingForTracking = order('AT-TRACK-NEEDED', {status: 3, payment: paid});
  const registered = order('AT-HAS-TRACK', {status: 3, payment: paid, parcel: track});
  const arrived = order('AT-ARRIVED', {status: 4, transitStage: 'tashkent', payment: paid});
  const ready = order('AT-PICKUP', {...arrived, id: 'AT-PICKUP', batchId: 'queue-pickup', pickupReadyAt: 1200});
  const delivered = order('AT-DELIVERED', {...ready, id: 'AT-DELIVERED', batchId: 'queue-delivered', status: 5});
  const cancelled = order('AT-CANCELLED', {cancelled: true});
  const orders = [intake, accepted, receipt, waitingForTracking, registered, arrived, ready, delivered, cancelled];
  db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run(accountId, 'Тестовая очередь', JSON.stringify({...saved, orders}), 1, 1, 2);
  const insertRequest = db.sqlite.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at,operator_confirmed_at) VALUES (?,?,?,?,?,?)');
  for (const [requestOrder, timestamp] of [[intake, null], [accepted, 1300], [cancelled, null]]) {
    insertRequest.run('request-' + requestOrder.id, accountId, requestOrder.batchId, requestOrder.id, requestOrder.createdAt, timestamp);
  }
  const cases = [
    ['new', [intake.id]],
    ['prepayment', [intake.id, accepted.id]],
    ['tracking', [waitingForTracking.id]],
    ['pickup', [ready.id]],
  ];
  for (const [task, expected] of cases) {
    const page = await operatorQueue(db, {tab: 'all', task});
    assert.deepEqual(new Set(page.orderIds), new Set(expected), task);
    assert.equal(page.total, expected.length, task);
  }
  assert.deepEqual((await operatorQueue(db, {tab: 'active', stage: 6, task: 'pickup', q: 'ПОЛУЧАТЕЛЬ'})).orderIds, [ready.id]);
  assert.equal((await operatorQueue(db, {tab: 'active', task: 'tracking', q: 'AT-PICKUP'})).total, 0);
  assert.deepEqual((await operatorQueue(db, {tab: 'active', task: 'tracking', order: ready.id})).orderIds, [ready.id]);
  db.sqlite.close();
});

test('oldest-first queue pagination reverses the full key, including orders placed together', async () => {
  const {db, accounts} = seed();
  const expected = allOrders(accounts).map(({account, order}) => ({...order, accountId: account.id})).sort(queueOrder).reverse();
  const ids = [];
  let cursor = null;
  for (let index = 0; index < expected.length; index += 3) {
    const page = await operatorQueue(db, {tab: 'all', sort: 'oldest', limit: 3, cursor});
    assert.equal(page.total, expected.length);
    ids.push(...page.orderIds);
    cursor = page.nextCursor;
  }
  assert.equal(cursor, null);
  assert.deepEqual(ids, expected.map((order) => order.id));
  db.sqlite.close();
});

test('the queue matches saved recipient and address, linked email, formatted phone, and request number',async()=>{
 const {db,accounts}=seed();
 const [anna,bob,carl]=accounts;
 const [first,second]=anna.state.orders;
 const changedDelivery={...first.delivery,recipient:'Ғулом Қодиров',address:'ул. Мукими, 27 [кв. 5]',phone:'+998 (99) 998-76-54'};
 const orders=[{...first,delivery:changedDelivery},second];
 const state={...anna.state,orders,communication:{...anna.state.communication,email:'customer@example.test',phone:'+998 (90) 999-12-34'}};
 db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify(state),anna.id);
 db.sqlite.prepare('INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,?,?,?)')
  .run('email:alias@example.test',anna.id,'google','alias@example.test',14);
 const requestId='b123456789abcdef0011223344556677';
 db.sqlite.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at) VALUES (?,?,?,?,?)')
  .run(requestId,anna.id,first.batchId,first.id,first.createdAt);
 const find=async q=>(await operatorQueue(db,{tab:'all',q})).orderIds;
 assert.deepEqual(await find('ғУЛОМ қОДИРОВ'),[first.id]);
 assert.deepEqual(await find('ул Мукими 27 [кв. 5]'),[first.id]);
 assert.deepEqual(await find('Ул. МУКИМИ, 27'),[first.id]);
 assert.deepEqual(await find('(99) 998-76'),[first.id]);
 assert.deepEqual(await find('1234998'),[],'a query must not span the buyer and recipient phones');
 assert.deepEqual(new Set(await find('customer@EXAMPLE.TEST')),new Set([first.id,second.id]));
 assert.deepEqual(new Set(await find('alias@example.test')),new Set([first.id,second.id]));
 assert.deepEqual(await find('#'+first.id.toLowerCase()),[first.id]);
 assert.deepEqual(await find('*?'),[],'search metacharacters are literal');
 assert.deepEqual(await find("' UNION SELECT '"),[],'quotes are literal in the bound phrase');
 const request=await operatorQueue(db,{tab:'all',q:requestId.toUpperCase(),limit:1});
 assert.equal(request.total,2);
 assert.equal(request.accounts.length,1);
 assert.equal(request.accounts[0].id,anna.id);
 assert.deepEqual(request.accounts[0].requests[first.batchId],{id:requestId,confirmedAt:null,operatorConfirmedAt:null});
 assert.deepEqual((await operatorQueue(db,{tab:'all',order:bob.state.orders[0].id})).accounts[0].requests,undefined);
 const page=await operatorQueue(db,{tab:'all',order:carl.state.orders[0].id});
 assert.equal(page.accounts[0].state.orders.length,1);
 db.sqlite.close();
});

test('verified Telegram handles respect role, relinking and checkout-specific proof',async t=>{
 const h=routeHarness();
 t.after(()=>h.db.sqlite.close());
 const {accounts:[anna,bob,carl]}=seed(h.db);
 const {GET}=await h.route('app/api/operations/route.ts');
 const setContact=h.db.sqlite.prepare('INSERT INTO market_telegram_contacts (subject,name,username,updated_at) VALUES (?,?,?,?)');
 setContact.run('tg:42','Fixture Bob','verified_bob',8);
 setContact.run('tg:555','Fixture proof','verified_checkout',8);
 const insertStaff=h.db.sqlite.prepare("INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES (?,?,?,?,'active',?,?)");
 insertStaff.run('support-test','support@fixture.test','Fixture support','support',1,1);
 insertStaff.run('warehouse-test','warehouse@fixture.test','Fixture warehouse','warehouse',1,1);
 const support=h.signIn({userId:'email:support@fixture.test',email:'support@fixture.test'});
 const warehouse=h.signIn({userId:'email:warehouse@fixture.test',email:'warehouse@fixture.test'});
 const customer=h.signIn({userId:anna.id,email:anna.id.slice(6)});
 const send=(q,cookie,extra='')=>h.call(GET,{url:'/api/operations?queue=1&tab=all&q='+encodeURIComponent(q)+extra,cookie});
 assert.equal((await send('@verified_bob')).status,401);
 assert.equal((await send('@verified_bob',customer)).status,403);
 const response=await send('@VeRiFiEd_BoB',support);
 assert.equal(response.status,200);
 const allowed=await response.json();
 assert.deepEqual(new Set(allowed.orderIds),new Set(bob.state.orders.map(order=>order.id)));
 for(const id of allowed.orderIds)assert.equal(allowed.accounts[0].telegramByOrder[id],'verified_bob');
 for(const q of ['verified_BOB','t.me/Verified_bob','https://t.me/verified_bob/']){
  assert.deepEqual((await (await send(q,support)).json()).orderIds,allowed.orderIds);
 }
 const restricted=await (await send('',warehouse,'&allowTelegram=1')).json();
 assert.ok(restricted.accounts.length>0);
 assert.ok(restricted.accounts.every(a=>!('telegramByOrder' in a)));
 assert.ok(!JSON.stringify(restricted).includes('verified_bob'));
 assert.deepEqual((await (await send('@verified_bob',warehouse,'&allowTelegram=1')).json()).orderIds,[]);
 h.db.sqlite.prepare('INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,?,?,?)')
  .run('tg:42',anna.id,'telegram','42',10);
 assert.deepEqual(new Set((await (await send('@verified_bob',support)).json()).orderIds),new Set(anna.state.orders.map(order=>order.id)));

 const proofOrder=carl.state.orders[0];
 const launchContact={phone:'+998977776655',telegramUsername:'unverified_input',savedAt:10};
 h.db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify({...carl.state,launchContact}),carl.id);
 h.db.sqlite.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at,confirmed_at,telegram_subject,contact_proof_at) VALUES (?,?,?,?,?,?,?,?)')
  .run('verified-proof-fixture',carl.id,proofOrder.batchId,proofOrder.id,proofOrder.createdAt,20,'tg:555',10);
 const proof=await (await send('https://t.me/verified_checkout',support)).json();
 assert.deepEqual(proof.orderIds,[proofOrder.id]);
 assert.deepEqual(proof.accounts[0].requests[proofOrder.batchId],{id:'verified-proof-fixture',confirmedAt:20,operatorConfirmedAt:null});
 assert.ok(!JSON.stringify(proof).includes('tg:555'));
 assert.deepEqual(proof.accounts[0].telegramByOrder,{[proofOrder.id]:'verified_checkout'});
 const all=async()=> (await (await send('',support)).json()).accounts;
 assert.deepEqual((await all()).find(a=>a.id===carl.id).telegramByOrder,{[proofOrder.id]:'verified_checkout'});
 assert.deepEqual((await all()).find(a=>a.id===bob.id).telegramByOrder,{});
 assert.deepEqual((await (await send('@unverified_input',support)).json()).orderIds,[]);
 h.db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify({...carl.state,launchContact:{...launchContact,savedAt:30}}),carl.id);
 assert.deepEqual((await (await send('@verified_checkout',support)).json()).orderIds,[]);
 assert.deepEqual((await all()).find(a=>a.id===carl.id).telegramByOrder,{});
 setContact.run('tg:100009','New owner','VERIFIED_BOB',100);
 assert.deepEqual((await (await send('@verified_bob',support)).json()).orderIds,[]);
 assert.deepEqual((await all()).find(a=>a.id===anna.id).telegramByOrder,{});
});

test('the queue keeps stable pages, SQL counts and a bounded projection over more than a thousand orders',async t=>{
 const {db,accounts}=seed();
 t.after(()=>db.sqlite.close());
 const sample=accounts[0].state.orders[0];
 const inserted=[],rowCounts=[];
 const insert=db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,?,?,?)');
 db.sqlite.exec('BEGIN');
 for(let customer=0;customer<420;customer++){
  const accountId=`email:batch-fixture-${customer}@example.test`;
  const orders=Array.from({length:3},(_,line)=>{
   const index=customer*3+line,status=index%6,id='AT-'+index.toString(16).padStart(12,'0');
   return {...sample,id,status,createdAt:Date.UTC(2026,11,1,0,Math.floor(index/25)),cancelled:index%21===0,
    variant:`Fixture variant ${index}`,batchId:`fixture-batch-${customer}`,warehouseInspection:undefined,
    transitStage:status===4 ? (index%4===0?'customs':'tashkent') : undefined};
  });
  const entries=orders.filter(order=>order.id.endsWith('a')).map(order=>({id:'refund-'+order.id,orderId:order.id,at:order.createdAt,amount:100,debit:'reserve',credit:'customer-credit',description:'Fixture credit'}));
  const state={...blank(),orders,entries};
  insert.run(accountId,`Покупатель ${customer}`,JSON.stringify(state),1,1,1);
  for(const order of orders)inserted.push({accountId,id:order.id,createdAt:order.createdAt,order,credit:orderCredit(entries,order.id)});
 }
 db.sqlite.exec('COMMIT');
 const observedDb={prepare(sql){
  const statement=(args)=>({bind:(...next)=>statement(next),all:async()=>{
   const results=db.sqlite.prepare(sql).all(...args);
   rowCounts.push(results.length);
   return {results};
  }});
  return statement([]);
 }};
 const expected=inserted.filter(item=>queueTabsOf(item.order,item.credit).active).sort(queueOrder);
 const counts={active:0,attention:0,done:0,refunds:0,weighing:0};
 for(const {order,credit} of inserted)for(const [key,flag] of Object.entries(queueTabsOf(order,credit)))if(flag)counts[key]++;
 const withoutFixtures=allOrders(accounts);
 for(const row of withoutFixtures)for(const [key,flag] of Object.entries(tabsFull(row)))if(flag)counts[key]++;
 const found=[];
 let cursor=null;
 do{
  const page=await operatorQueue(observedDb,{tab:'active',q:'batch-fixture',cursor,limit:100});
  assert.equal(page.total,expected.length);
  assert.deepEqual(page.counts,counts);
  assert.ok(page.orderIds.length<=100);
  found.push(...page.orderIds);
  cursor=page.nextCursor;
 }while(cursor);
 assert.deepEqual(found,expected.map(item=>item.id));
 assert.ok(rowCounts.length>12&&rowCounts.every(count=>count<=100),'no query returns the whole result set to the app');
 assert.deepEqual(await operatorQueueCounts(observedDb),counts);
 assert.equal(rowCounts.at(-1),1);
 const customs=await operatorQueue(observedDb,{tab:'all',stage:5,q:'batch-fixture',limit:100});
 assert.equal(customs.total,expected.filter(item=>parcelStageOf(item.order)===5).length);
});

test('receipt payment orders are ready for buyout and wait for the actual payment mark in Tashkent',()=>{
 const {db,accounts}=seed();
 const order=accounts[2].state.orders[0];
 const pending={...order,manualCheckout:true,payment:{...order.payment,onReceipt:true}};
 assert.deepEqual(operatorNextStep(pending),{kind:'yours',key:'buyout'});
 const ready={...pending,status:4,transitStage:'tashkent'};
 assert.deepEqual(operatorNextStep(ready,{receiptPaymentReady:false}),{kind:'waiting',key:'receiptPayment'});
 assert.deepEqual(operatorNextStep(ready,{receiptPaymentReady:true}),{kind:'yours',key:'receiptPayment'});
 assert.deepEqual(operatorNextStep({...ready,payment:{...ready.payment,status:'paid'}}),{kind:'yours',key:'deliver'});
 db.sqlite.close();
});

test('the queue marks an operator step overdue after its usual wait', () => {
  assert.equal(operatorStepOverdue('problem', 0), false);
  assert.equal(operatorStepOverdue('problem', 1), true);
  assert.equal(operatorStepOverdue('buyout', 1), false);
  assert.equal(operatorStepOverdue('buyout', 2), true, 'a paid order waits two days for its buyout at most');
  assert.equal(operatorStepOverdue('storeShipping', 6), false, 'stores ship to the warehouse in 3–7 days');
  assert.equal(operatorStepOverdue('storeShipping', 18), true);
  assert.equal(operatorStepOverdue('weigh', 3), true);
  const source = fs.readFileSync(new URL('../app/order-workspace.tsx', import.meta.url), 'utf8');
  assert.match(source, /step\.kind === "yours" && operatorStepOverdue\(step\.key, idle\) \? " is-overdue"/);
});
