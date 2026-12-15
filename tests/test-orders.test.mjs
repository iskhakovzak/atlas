import assert from 'node:assert/strict';
import test from 'node:test';
import {addToCart,blank,cartSignature,checkoutCart,confirmDemoBatchPayment,parseState,products} from '../lib/market/domain.ts';
import {writeProjection} from '../lib/market/projection.ts';
import {customsVersion} from '../lib/market/world.ts';
import {routeHarness} from './support/route-harness.mjs';

const now = Date.parse('2026-12-01T09:00:00Z');
const primary = {userId:'email:owner@atlas.test',email:'owner@atlas.test'};
const buyer = {userId:'email:buyer@atlas.test',email:'buyer@atlas.test'};

function savedTestOrders(h, user, prefix) {
  const product = products.find(item => !item.sourceUrl && item.variants.length > 1);
  const first = addToCart(blank(),product,product.variants[0],now);
  const cart = addToCart(first,product,product.variants[1],now);
  let state = checkoutCart(cart,prefix+'-batch',cartSignature(cart.cart),false,now,customsVersion);
  const pending = state.orders.reduce((total,order) => total+order.payment.amount,0);
  state = confirmDemoBatchPayment(state,prefix+'-batch',pending,now+1000);
  state.orders = state.orders.map((order,index) => ({...order,id:prefix+'-'+(index+1)}));
  const entry = {id:prefix+'-test-entry',orderId:state.orders[0].id,at:now,amount:1,
    debit:'demo-provider',credit:'order-funds',description:'Payment fixture'};
  state.entries = [entry];
  state.notifications = [{id:prefix+'-notice',orderId:state.orders[0].id,at:now,title:'Fixture',message:'Fixture',read:false}];
  h.db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)')
    .run(user.userId,'Fixture',JSON.stringify(state),now,now);
  return state;
}

test('primary operator can archive and restore an entire own test order without touching other orders or books',async()=>{
  const h = routeHarness();
  const original = savedTestOrders(h,primary,'OWN');
  const other = savedTestOrders(h,buyer,'OTHER');
  await writeProjection(h.db,primary.userId,original,{now});
  const [testOrders,operations,backup] = await Promise.all([
    h.route('app/api/operations/test-orders/route.ts'),h.route('app/api/operations/route.ts'),h.route('app/api/backup/route.ts'),
  ]);
  const cookie = h.signIn(primary);
  const buyerCookie = h.signIn(buyer);
  const read = () => h.call(testOrders.GET,{cookie});
  const write = (body,options={}) => h.call(testOrders.POST,{method:'POST',cookie,body,...options});
  const ownState = () => parseState(h.db.sqlite.prepare('SELECT state FROM market_accounts WHERE user_id=?').get(primary.userId).state);
  const req = {kind:'archive',orderId:original.orders[0].id,revision:0,confirm:true};
  const finance = () => h.db.sqlite.prepare('SELECT * FROM market_order_finance WHERE customer_id=? ORDER BY order_id').all(primary.userId);
  const beforeBooks = finance();
  assert.equal(beforeBooks.length,2);
  const choices = await (await read()).json();
  assert.deepEqual(choices.eligible,{'OWN-1':2,'OWN-2':2});
  assert.deepEqual(choices.archived,[]);
  h.db.sqlite.prepare('INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('other-admin','assistant@atlas.test','Other admin','admin','active',now,now);
  for (const [attendee,status] of [[undefined,401],[buyerCookie,403],[h.signIn({userId:'email:assistant@atlas.test',email:'assistant@atlas.test'}),403]]) {
    assert.equal((await h.call(testOrders.GET,{cookie:attendee})).status,status);
    assert.equal((await write(req,{cookie:attendee})).status,status);
  }
  assert.equal((await write(req,{origin:'https://other.atlas.test'})).status,403);
  assert.equal((await write({...req,confirm:false})).status,400);
  assert.equal((await write({...req,orderId:'OTHER-1'})).status,404);
  const done = await write(req);
  assert.equal(done.status,200,await done.clone().text());
  const archived = await done.json();
  assert.deepEqual(archived.eligible,{});
  assert.deepEqual(archived.archived[0].orders.map(order=>order.id),['OWN-1','OWN-2']);
  assert.equal(archived.revision,1);
  assert.deepEqual(ownState().orders,[]);
  assert.deepEqual(ownState().entries,[]);
  assert.deepEqual(ownState().notifications,[]);
  assert.deepEqual(ownState().checkoutKeys,original.checkoutKeys);
  assert.deepEqual(finance(),beforeBooks);
  const queue = await h.call(operations.GET,{url:'/api/operations?queue=1&tab=all&q=OWN-1',cookie});
  assert.deepEqual((await queue.json()).orderIds,[]);
  const download = await h.call(backup.GET,{url:'/api/backup?scope=orders',cookie});
  const csv = await download.text();
  assert.doesNotMatch(csv,/OWN-1|OWN-2/);
  assert.match(csv,/OTHER-1/);
  assert.deepEqual(parseState(h.db.sqlite.prepare('SELECT state FROM market_accounts WHERE user_id=?').get(buyer.userId).state).orders,parseState(JSON.stringify(other)).orders);
  const restore = {kind:'restore',id:archived.archived[0].id,revision:archived.revision};
  assert.equal((await write({...restore,revision:0})).status,409);
  const restored = await write(restore);
  assert.equal(restored.status,200,await restored.clone().text());
  assert.deepEqual((await restored.json()).archived,[]);
  assert.deepEqual(ownState(),parseState(JSON.stringify(original)));
  assert.deepEqual(finance(),beforeBooks);
  assert.deepEqual(h.db.sqlite.prepare("SELECT action FROM market_audit_events WHERE action LIKE 'order.test-%' ORDER BY rowid").all().map(row=>row.action),['order.test-archive','order.test-restore']);
});

test('archive refuses a request with an advanced line or credit entries',async()=>{
  const h = routeHarness();
  const seed = savedTestOrders(h,primary,'OWN');
  const routes = await h.route('app/api/operations/test-orders/route.ts');
  const cookie = h.signIn(primary);
  const prepare = h.db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?');
  const write = () => h.call(routes.POST,{method:'POST',cookie,body:{kind:'archive',orderId:'OWN-1',revision:0,confirm:true}});
  const advanced = {...seed,orders:seed.orders.map(order=>order.id==='OWN-2'?{...order,status:1}:order)};
  prepare.run(JSON.stringify(advanced),primary.userId);
  assert.equal((await (await write()).json()).errorCode,'err_105');
  const credit = {...seed,entries:seed.entries.map(entry=>({...entry,credit:'customer-credit'}))};
  prepare.run(JSON.stringify(credit),primary.userId);
  assert.equal((await (await write()).json()).errorCode,'err_105');
  assert.equal(h.db.sqlite.prepare("SELECT count(*) AS n FROM market_settings WHERE key LIKE 'test-order-archive:%'").get().n,0);
});

test('a refusal to write the archive leaves the original orders and revision intact',async()=>{
  const h = routeHarness();
  const original = savedTestOrders(h,primary,'OWN');
  const routes = await h.route('app/api/operations/test-orders/route.ts');
  const cookie = h.signIn(primary);
  h.db.sqlite.exec(`CREATE TRIGGER fail_fixture_archive BEFORE INSERT ON market_settings
    WHEN NEW.key LIKE 'test-order-archive:%' BEGIN SELECT RAISE(ABORT,'fixture failure'); END`);
  const reply = await h.call(routes.POST,{method:'POST',cookie,body:{kind:'archive',orderId:'OWN-1',revision:0,confirm:true}});
  assert.equal(reply.status,503);
  const current = h.db.sqlite.prepare('SELECT state,revision FROM market_accounts WHERE user_id=?').get(primary.userId);
  assert.equal(current.revision,0);
  assert.deepEqual(parseState(current.state),parseState(JSON.stringify(original)));
  assert.equal(h.db.sqlite.prepare("SELECT count(*) AS n FROM market_audit_events WHERE action='order.test-archive'").get().n,0);
});

// 10.12.2026: customers who write to drop an order. Unpaid requests can be removed (restorable); a paid one is cancelled.
function savedCustomerRequest(h, user, prefix, paid) {
  const product = products.find(item => !item.sourceUrl && item.variants.length > 1);
  const cart = addToCart(addToCart(blank(),product,product.variants[0],now),product,product.variants[1],now);
  let state = checkoutCart(cart,prefix+'-batch',cartSignature(cart.cart),false,now,customsVersion);
  if (paid) state = confirmDemoBatchPayment(state,prefix+'-batch',state.orders.reduce((total,order) => total+order.payment.amount,0),now+1000);
  state.orders = state.orders.map((order,index) => ({...order,id:prefix+'-'+(index+1)}));
  if (paid) state.entries = [{id:prefix+'-paid',orderId:state.orders[0].id,at:now,amount:1,debit:'demo-provider',credit:'order-funds',description:'Payment fixture'}];
  h.db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)')
    .run(user.userId,'Buyer',JSON.stringify(state),now,now);
  return state;
}

test('the primary operator removes a customer\'s unpaid request from the queue and can restore it', async () => {
  const h = routeHarness();
  savedTestOrders(h,primary,'OWN');
  const original = savedCustomerRequest(h,buyer,'CUST',false);
  const testOrders = await h.route('app/api/operations/test-orders/route.ts');
  const cookie = h.signIn(primary);
  const write = (body,options={}) => h.call(testOrders.POST,{method:'POST',cookie,body,...options});
  const buyerState = () => parseState(h.db.sqlite.prepare('SELECT state,revision FROM market_accounts WHERE user_id=?').get(buyer.userId).state);
  const req = {kind:'archive',orderId:'CUST-1',revision:0,confirm:true,accountId:buyer.userId};
  assert.equal((await write(req,{cookie:h.signIn(buyer)})).status,403,'a customer cannot remove orders');
  assert.equal((await write({...req,revision:5})).status,409,'the customer account revision is checked');
  const done = await write(req);
  assert.equal(done.status,200,await done.clone().text());
  const summary = await done.json();
  const entry = summary.archived.find(item => item.accountId === buyer.userId);
  assert.ok(entry && entry.own === false);
  assert.deepEqual(entry.orders.map(order => order.id),['CUST-1','CUST-2'],'the whole request leaves together');
  assert.deepEqual(buyerState().orders,[]);
  assert.equal(summary.revision,0,'the operator\'s own account is untouched');
  const restored = await write({kind:'restore',id:entry.id,revision:summary.revision,accountId:buyer.userId});
  assert.equal(restored.status,200,await restored.clone().text());
  assert.deepEqual(buyerState().orders,parseState(JSON.stringify(original)).orders);
  assert.deepEqual(h.db.sqlite.prepare("SELECT action FROM market_audit_events WHERE action IN ('order.archive','order.restore') ORDER BY rowid").all().map(row => row.action),['order.archive','order.restore']);
});

test('a customer\'s paid request cannot be removed: it is cancelled instead', async () => {
  const h = routeHarness();
  savedTestOrders(h,primary,'OWN');
  savedCustomerRequest(h,buyer,'PAID',true);
  const testOrders = await h.route('app/api/operations/test-orders/route.ts');
  const response = await h.call(testOrders.POST,{method:'POST',cookie:h.signIn(primary),body:{kind:'archive',orderId:'PAID-1',revision:0,confirm:true,accountId:buyer.userId}});
  assert.equal(response.status,409);
  assert.equal((await response.json()).errorCode,'err_105');
  assert.equal(parseState(h.db.sqlite.prepare('SELECT state FROM market_accounts WHERE user_id=?').get(buyer.userId).state).orders.length,2);
});

test('operator cancellation defaults to one line, batch cancellation is explicit, atomic and never attributes the decision to the buyer', async () => {
  const {applyAction,actionSchema}=await import('../lib/market/actions.ts');
  const {renderHistory,renderNotification}=await import('../lib/market/history-copy.ts');
  const h=routeHarness(), original=savedCustomerRequest(h,buyer,'BATCH',false);
  const {slimQueueAccount}=await import('../lib/market/operator-queue.ts');
  const fromQueue=state=>slimQueueAccount({state,id:buyer.userId,name:'Test',revision:0,updatedAt:now},new Set(['BATCH-1'])).state.orders;
  assert.equal(fromQueue({...original,orders:original.orders.map(o=>({...o,status:1,manualCheckout:true,payment:{...o.payment,status:'pending'}}))}).length,2);
  assert.equal(fromQueue({...original,orders:original.orders.map(o=>({...o,cancelled:true}))}).length,2);
  const single=actionSchema.parse({type:'operator-cancel',id:'BATCH-1',byStaff:true,reason:'Нет в наличии'});
  assert.equal(applyAction(original,single,true).orders.filter(o=>o.cancelled).length,1);
  const action=actionSchema.parse({...single,batchSize:2});
  assert.throws(()=>applyAction(original,action,false));
  assert.throws(()=>applyAction(original,{...action,batchSize:3},true));
  const purchased={...original,orders:original.orders.map((o,i)=>i?{...o,status:1}:o)};
  assert.throws(()=>applyAction(purchased,action,true));
  assert.ok(purchased.orders.every(o=>!o.cancelled));
  const next=applyAction(original,action,true);
  assert.ok(next.orders.every(o=>o.cancelled));
  assert.match(renderHistory(next.orders[0].history.at(-1),'ru'),/оператором: Нет в наличии/);
  assert.match(renderNotification(next.notifications[0],'ru').message,/отменён оператором/);
  assert.equal(next.entries.length,0);
});

async function purgeFixture(own=false) {
  const h=routeHarness(),db=h.db.sqlite;
  const personal=savedTestOrders(h,primary,'TEST');
  const target=own?primary:buyer;
  let original=personal;
  if(!own){
    original=savedCustomerRequest(h,buyer,'CANCEL',false);
    const {cancelOrderByStaff}=await import('../lib/market/domain.ts');
    original=cancelOrderByStaff(original,'CANCEL-1',undefined,now+500,true,2);
    db.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify(original),buyer.userId);
  }
  await writeProjection(h.db,target.userId,original,{now});
  const first=original.orders[0];
  db.prepare('INSERT OR IGNORE INTO market_order_requests(id,account_id,batch_id,order_id,created_at) VALUES (?,?,?,?,?)')
    .run('req-purge',target.userId,first.batchId,first.id,now);
  const api=await h.route('app/api/operations/test-orders/route.ts');
  const cookie=h.signIn(primary);
  const write=(body,options={})=>h.call(api.POST,{method:'POST',cookie,body,...options});
  const archived=await write({kind:'archive',accountId:target.userId,orderId:first.id,revision:0,confirm:true});
  assert.equal(archived.status,200,await archived.clone().text());
  const entry=(await archived.json()).archived[0];
  assert.equal(entry.canPurge,true);
  const purge={kind:'purge',id:entry.id,accountId:target.userId,orderId:first.id,confirm:true};
  const restore={kind:'restore',id:entry.id,accountId:target.userId,revision:1};
  return {db,h,write,purge,restore,first};
}

for(const own of [false,true])test('permanent deletion only from archive, '+(own?'own trial':'cancelled unpaid request'),async()=>{
  const {db,h,write,purge,restore,first}=await purgeFixture(own);
  assert.equal((await write(purge,{cookie:h.signIn(buyer)})).status,403);
  assert.equal((await write(purge,{origin:'https://other.atlas.test'})).status,403);
  assert.equal((await write({...purge,confirm:false})).status,400);
  assert.equal((await write({...purge,orderId:'wrong'})).status,409);
  assert.equal((await write({...purge,accountId:'email:unknown@atlas.test'})).status,404);
  const done=await write(purge);
  assert.equal(done.status,200,await done.clone().text());
  assert.deepEqual((await done.json()).archived,[]);
  for(const table of ['market_order_records','market_order_events','market_order_fee_lines','market_order_finance','market_order_requests']){
    const key=table==='market_order_records'?'id':'order_id';
    assert.equal(db.prepare('SELECT COUNT(*) n FROM '+table+' WHERE '+key+'=?').get(first.id).n,0,table);
  }
  assert.equal((await write(restore)).status,404);
  assert.equal((await write(purge)).status,404);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM market_audit_events WHERE action='order.purge'").get().n,1);
});

test('a restored order cannot be purged by another open tab',async()=>{
  const {db,write,purge,restore}=await purgeFixture();
  assert.equal((await write(restore)).status,200);
  assert.equal((await write(purge)).status,404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM market_order_records').get().n,2);
});

test('purge rolls back on database errors and never removes ledger records',async()=>{
  const {db,write,purge,restore,first}=await purgeFixture();
  db.exec("CREATE TRIGGER refuse_purge BEFORE DELETE ON market_settings BEGIN SELECT RAISE(ABORT,'refuse'); END");
  assert.equal((await write(purge)).status,503);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM market_order_records').get().n,2);
  db.exec('DROP TRIGGER refuse_purge');
  db.prepare("INSERT INTO market_ledger_entries(id,kind,amount_uzs,occurred_on,order_id,created_by,created_at) VALUES ('fixture','carrier',3000,'2026-12-15',?,?,?)").run(first.id,primary.userId,now);
  assert.equal((await write(purge)).status,409);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM market_audit_events WHERE action='order.purge'").get().n,0);
  assert.equal((await write(restore)).status,200);
});
