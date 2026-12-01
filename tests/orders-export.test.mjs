import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {routeHarness} from './support/route-harness.mjs';

const url = '/api/backup?scope=orders';
const owner = {userId: 'email:owner@atlas.test', email: 'owner@atlas.test'};
const now = Date.parse('2026-12-01T09:30:00Z');

const order = (id, extra = {}) => ({
  id, createdAt: now, status: 0, product: {name: 'Тестовый товар'}, variant: 'Синий, M', ...extra,
});

function seed(db, id, name, orders, extra = {}) {
  db.prepare('INSERT INTO market_accounts (user_id,name,state,created_at,updated_at) VALUES (?,?,?,?,?)')
    .run(id,name,JSON.stringify({orders,...extra}),now,now);
}

const checksumOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('only the system administrator can download orders, and the full backup keeps its existing contract', async () => {
  const h = routeHarness();
  const {GET} = await h.route('app/api/backup/route.ts');
  const staff = h.db.sqlite.prepare('INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)');
  const cookie = h.signIn(owner);
  staff.run('fixture','finance@atlas.test','Finance','finance','active',now,now);
  for (const [session,headers,status] of [
    [undefined,{},401],
    [h.signIn({userId:'email:buyer@atlas.test',email:'buyer@atlas.test'}),{},403],
    [h.signIn({userId:'email:finance@atlas.test',email:'finance@atlas.test'}),{},403],
    [cookie,{'sec-fetch-site':'cross-site'},403],
    [cookie,{origin:'https://other.atlas.test'},403],
  ]) {
    const response = await h.call(GET,{url,cookie:session,headers});
    assert.equal(response.status,status);
    assert.equal(response.headers.get('content-disposition'),null);
  }
  for (const badUrl of ['/api/backup?scope=order','/api/backup?scope=orders&scope=orders']) {
    assert.equal((await h.call(GET,{url:badUrl,cookie})).status,400);
  }
  assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_audit_events').get().n,0);

  const direct = await h.call(GET,{url,cookie,headers:{'sec-fetch-site':'none'}});
  assert.equal(direct.status,200);
  const first = await direct.text();
  assert.equal(first.trim().split('\r\n').length,1);
  const full = await h.call(GET,{url:'/api/backup',cookie});
  assert.equal(full.status,200);
  assert.match(full.headers.get('content-disposition'),/^attachment; filename="atlas-backup-\d{4}-\d{2}-\d{2}\.json"$/);
  const raw = await full.text();
  assert.equal(full.headers.get('x-atlas-checksum'),checksumOf(raw));
  const body = JSON.parse(raw);
  assert.equal(body.format,'atlas-backup-v1');
  assert.equal(body.scope,'selected-d1-tables');
  assert.ok(Array.isArray(body.tables.market_accounts));
  assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_backup_exports').get().n,1);
});

test('exports only the selected snapshot fields, escaping CSV formulas and preserving old order lines', async () => {
  const h = routeHarness();
  const db = h.db.sqlite;
  const {GET} = await h.route('app/api/backup/route.ts');
  const id = 'email:buyer@atlas.test';
  seed(db,id,'Покупатель',[order('AT-NEW',{
    batchId:'fixture-batch', manualCheckout:true, status:4, transitStage:'tashkent', quantity:2,
    product:{name:'\t=1+2; "товар"',internalToken:'PRODUCT_FIXTURE_SECRET'}, variant:'＠variant',
    payment:{id:'PAYMENT_FIXTURE_SECRET',status:'pending',amount:128000,onReceipt:true},
    parcel:{trackingNumber:'00000000000000001',warehouseCode:'WAREHOUSE_FIXTURE_SECRET'},
    delivery:{recipient:'\u200b+1+2',phone:'+998901234567',region:'Ташкент',city:'Ташкент',address:'Улица; 12',postalCode:'100001',comment:'DELIVERY_FIXTURE_SECRET'},
    identity:{passportMasked:'PASSPORT_FIXTURE_SECRET'}, history:[{text:'HISTORY_FIXTURE_SECRET'}],
  }),order('AT-OLD',{createdAt:now-1000,status:5}),order('AT-CANCEL',{cancelled:true,payment:{status:'pending',amount:128000}})],{
    launchContact:{phone:'+998900000000',telegramUsername:'unverified_fixture',savedAt:now},
    communication:{email:'uncertified@atlas.test',phone:'+998900000001'},
    deliveryProfile:{address:'ACCOUNT_ADDRESS_FIXTURE_SECRET'},
  });
  const cookie = h.signIn(owner);
  const response = await h.call(GET,{url,cookie,headers:{'sec-fetch-site':'same-origin'}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'text/csv; charset=utf-8');
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.match(response.headers.get('content-disposition'),/^attachment; filename="atlas-orders-\d{4}-\d{2}-\d{2}\.csv"$/);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...bytes.slice(0,3)],[0xef,0xbb,0xbf]);
  const [headers,cancelled,fresh,old] = new TextDecoder().decode(bytes).trimEnd().split('\r\n');
  assert.equal(headers.split(';').length,15);
  assert.equal(fresh,`AT-NEW;2026-12-01T09:30:00.000Z;buyer@atlas.test;Покупатель;'\u200b+1+2;'+998901234567;"Ташкент, Улица; 12, 100001";;"'\t=1+2; ""товар""";'＠variant;2;В Ташкенте;128000;Оплата при получении;'00000000000000001`);
  assert.equal(old,'AT-OLD;2026-12-01T09:29:59.000Z;buyer@atlas.test;Покупатель;;;;;Тестовый товар;Синий, M;1;Доставлен;;Нет записи об оплате;');
  assert.match(cancelled,/;Отменён;128000;Отмена до оплаты;$/);
  assert.doesNotMatch(new TextDecoder().decode(bytes),/FIXTURE_SECRET|uncertified@|unverified_fixture/);
  assert.equal(response.headers.get('x-atlas-checksum'),checksumOf(bytes));
  const audit = db.prepare('SELECT action,entity_id,details FROM market_audit_events').get();
  assert.equal(audit.action,'backup.orders.export');
  assert.equal(audit.entity_id,null);
  assert.deepEqual(JSON.parse(audit.details),{records:3,checksum:checksumOf(bytes)});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM market_backup_exports').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM market_order_records').get().n,0);
  assert.equal(db.prepare('SELECT revision FROM market_accounts WHERE user_id=?').get(id).revision,0);
});

test('exported Telegram handles need a current link or checkout proof and the latest observed owner', async () => {
  const h = routeHarness();
  const db = h.db.sqlite;
  const {GET} = await h.route('app/api/backup/route.ts');
  const link = db.prepare('INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,?,?,?)');
  const contact = db.prepare('INSERT INTO market_telegram_contacts (subject,name,username,updated_at) VALUES (?,?,?,?)');
  const proof = db.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at,confirmed_at,telegram_subject,contact_proof_at) VALUES (?,?,?,?,?,?,?,?)');
  const verifiedPhone = {launchContact:{phone:'+998901234567',savedAt:now}};
  seed(db,'tg:1','Тест',[order('AT-NATIVE')]);
  seed(db,'tg:2','Переезд',[order('AT-MOVED')]);
  seed(db,'email:linked@atlas.test','Привязка',[order('AT-LINKED')]);
  seed(db,'phone:+998901234567','Телефон',[order('AT-PROVED',{batchId:'batch'}),order('AT-SIBLING')],verifiedPhone);
  seed(db,'email:changed@atlas.test','Телефон изменён',[order('AT-CHANGED',{batchId:'batch'})],verifiedPhone);
  seed(db,'email:reused@atlas.test','Старый ник',[order('AT-REUSED')]);
  seed(db,'email:proof-moved@atlas.test','Старый заказ',[order('AT-PROOF-MOVED',{batchId:'batch'})],verifiedPhone);
  seed(db,'email:unconfirmed@atlas.test','Без подтверждения',[order('AT-UNCONFIRMED',{batchId:'batch'})],verifiedPhone);
  seed(db,'tg:9','Вход с почтой',[order('AT-ATTACHED-EMAIL')]);
  link.run('tg:2','email:linked@atlas.test','telegram','Не публичное имя',now);
  link.run('tg:5','email:reused@atlas.test','telegram','Не публичное имя',now);
  link.run('email:attached@atlas.test','tg:9','google','attached@atlas.test',now);
  for (const [id,name,at] of [[1,'native_fixture',now],[2,'moved_fixture',now],[3,'proven_fixture',now],[4,'changed_fixture',now],[5,'Reused_Fixture',now-1],[6,'reused_fixture',now],[8,'unconfirmed_fixture',now]]) {
    contact.run(`tg:${id}`,'Telegram fixture',name,at);
  }
  proof.run('proof','phone:+998901234567','batch','AT-PROVED',now,now,'tg:3',now);
  proof.run('changed','email:changed@atlas.test','batch','AT-CHANGED',now,now,'tg:4',now-1);
  proof.run('moved','email:proof-moved@atlas.test','batch','AT-PROOF-MOVED',now,now,'tg:2',now);
  proof.run('unconfirmed','email:unconfirmed@atlas.test','batch','AT-UNCONFIRMED',now,null,'tg:8',now);

  const response = await h.call(GET,{url,cookie:h.signIn(owner)});
  assert.equal(response.status,200);
  const fields = (await response.text()).trimEnd().split('\r\n').slice(1).map(line=>line.split(';'));
  const telegram = Object.fromEntries(fields.map(row=>[row[0],row[7]]));
  assert.deepEqual(telegram,{
    'AT-NATIVE':'https://t.me/native_fixture','AT-MOVED':'','AT-LINKED':'https://t.me/moved_fixture',
    'AT-PROVED':'https://t.me/proven_fixture','AT-SIBLING':'','AT-CHANGED':'','AT-REUSED':'',
    'AT-PROOF-MOVED':'','AT-UNCONFIRMED':'','AT-ATTACHED-EMAIL':'',
  });
  assert.equal(fields.find(row=>row[0]==='AT-NATIVE')[2],'Тест');
  assert.equal(fields.find(row=>row[0]==='AT-PROVED')[2],"'+998901234567");
  assert.equal(fields.find(row=>row[0]==='AT-ATTACHED-EMAIL')[2],'attached@atlas.test');
});
