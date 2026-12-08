import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {importDraft} from '../lib/market/catalog-editor.ts';
import {tariff} from '../lib/market/domain.ts';

// Customer link drafts and stock answers live in their own tables (8 December 2026, migration 0028).
const owner = {userId:'email:owner@atlas.test',email:'owner@atlas.test'};
const buyer = {userId:'email:buyer@atlas.test',email:'buyer@atlas.test'};
const sourceUrl = 'https://www.hoka.com/products/customer-signal-fixture';
const image = 'https://cdn.shopify.com/signal.jpg';
const extracted = {sourceUrl,title:'Signal shoes',brand:'HOKA',category:'Обувь',image,images:[image],price:35,currency:'USD',
  variants:[{id:'1',label:'8',size:'8',available:true,availabilityKnown:true,price:35,image}],variantsComplete:true,warnings:[]};
const product = {id:'signal',name:'Signal shoes',brand:'HOKA',category:'Обувь',usd:35,weight:1.3,boxedWeight:1,image,variants:['8'],
  sourceUrl:sourceUrl+'?utm_source=mail',sourceVariantId:'1',sourceCurrency:'USD',sourcePrice:35,sourceShippingUsd:10,sourceShippingEstimated:true,country:'США'};
const draft = (url = sourceUrl) => importDraft({...extracted,sourceUrl:url},[],'США',Date.now()-1000);

function storeCatalog(h, document) {
  h.db.sqlite.prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('catalog',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify(document),Date.now(),owner.userId);
}
const catalogHead = h => h.db.sqlite.prepare("SELECT value FROM market_settings WHERE key='catalog'").get()?.value;
const links = h => h.db.sqlite.prepare('SELECT id,source_url,draft,created_at,updated_at FROM market_catalog_customer_links ORDER BY id').all();
const reports = h => h.db.sqlite.prepare('SELECT * FROM market_catalog_availability_reports ORDER BY created_at').all();

function setup(t, document) {
  const h = routeHarness();
  t.after(() => h.db.sqlite.close());
  if (document) storeCatalog(h, document);
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,?)").run(JSON.stringify({...tariff,fxSource:'manual'}),Date.now(),owner.userId);
  return h;
}

test('a customer link becomes a draft in its own table without rewriting the catalog', async t => {
  const published = draft('https://www.hoka.com/products/already-in-catalog');
  const h = setup(t, {revision:4,entries:[{id:'card',draft:published,published,queueState:'published'}],collections:[],bundledSyncDisabled:true});
  const {addCustomerLinkDraft} = await h.route('lib/market/catalog-server.ts');
  const head = catalogHead(h);
  const first = await addCustomerLinkDraft(product, extracted, 1000);
  assert.equal(first.added, true);
  assert.match(first.id, /^customer-/);
  assert.equal(catalogHead(h), head, 'the shared catalog is not written');
  const [row] = links(h);
  assert.equal(row.id, first.id);
  assert.equal(row.source_url, sourceUrl);
  assert.match(JSON.parse(row.draft).reviewReasons[0], /запроса покупателя/);
  // Asked for again: the same draft keeps its id and gets the newer snapshot and another month.
  const again = await addCustomerLinkDraft({...product,sourcePrice:30}, {...extracted,price:30}, 2000);
  assert.equal(again.id, first.id);
  assert.equal(links(h).length, 1);
  assert.equal(links(h)[0].updated_at, 2000);
  assert.equal(JSON.parse(links(h)[0].draft).price, 30);
  // A page the catalog already has is not a customer link.
  assert.deepEqual(await addCustomerLinkDraft({...product,sourceUrl:'https://www.hoka.com/products/already-in-catalog'}, extracted, 3000), {added:false});
  assert.equal(links(h).length, 1);
});

test('customer links keep 30 days and at most 5000 rows', async t => {
  const h = setup(t, {revision:1,entries:[],collections:[],bundledSyncDisabled:true});
  const now = Date.now(), day = 86_400_000;
  const insert = h.db.sqlite.prepare('INSERT INTO market_catalog_customer_links (id,source_url,draft,created_at,updated_at) VALUES (?,?,?,?,?)');
  insert.run('customer-expired','https://www.hoka.com/products/expired','{}',now-40*day,now-31*day);
  h.db.sqlite.exec('BEGIN');
  for (let index = 0; index < 5000; index++) insert.run(`customer-${String(index).padStart(5,'0')}`,`https://www.hoka.com/products/p${index}`,'{}',now-day,now-day+index);
  h.db.sqlite.exec('COMMIT');
  const {addCustomerLinkDraft} = await h.route('lib/market/catalog-server.ts');
  const added = await addCustomerLinkDraft(product, extracted, now);
  const count = h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_catalog_customer_links').get().n;
  assert.equal(count, 5000);
  const ids = new Set(h.db.sqlite.prepare('SELECT id FROM market_catalog_customer_links').all().map(row => row.id));
  assert.ok(ids.has(added.id));
  assert.ok(!ids.has('customer-expired'));
  assert.ok(!ids.has('customer-00000'), 'the oldest row past the cap goes');
  assert.ok(ids.has('customer-04999'));
});

test('stock answers are stored apart, flag the card for the operator and close with an operator action', async t => {
  const card = draft();
  const h = setup(t, {revision:2,entries:[{id:'card',draft:card,published:card,queueState:'published'}],collections:[],bundledSyncDisabled:true});
  const {POST:report} = await h.route('app/api/catalog-availability/route.ts');
  const {GET,POST} = await h.route('app/api/catalog/route.ts');
  const customer = h.signIn(buyer), cookie = h.signIn(owner);
  const head = catalogHead(h);
  const answer = answer => h.call(report,{url:'/api/catalog-availability',method:'POST',cookie:customer,body:{productId:'card',sourceUrl,answer,variant:'8'}});
  assert.equal((await answer('available')).status, 200);
  const unavailable = await answer('unavailable');
  assert.equal(unavailable.status, 200);
  assert.deepEqual(await unavailable.json(), {saved:true,revision:2});
  assert.equal(catalogHead(h), head, 'the shared catalog is not written');
  assert.deepEqual(reports(h).map(row => [row.answer,row.reporter_id,row.resolved_at]), [['unavailable',buyer.userId,null]], 'a newer answer replaces the open one');
  const missing = await h.call(report,{url:'/api/catalog-availability',method:'POST',cookie:customer,body:{productId:'nope',sourceUrl,answer:'available'}});
  assert.equal(missing.status, 400);

  const view = (await (await h.call(GET,{url:'/api/catalog?admin=1',cookie})).json()).document;
  assert.equal(view.availabilityReports.length, 1);
  assert.match(view.entries[0].draft.reviewReasons.join(' '), /Покупатель сообщил/);
  const hidden = await h.call(POST,{url:'/api/catalog',method:'POST',cookie,body:{revision:2,command:{kind:'hide',ids:['card']}}});
  assert.equal(hidden.status, 200);
  const {document} = await hidden.json();
  assert.equal(document.revision, 3);
  assert.ok(reports(h)[0].resolved_at, 'the hide resolves the answer in its table');
  const {readCatalogSnapshot} = await h.route('lib/market/catalog-server.ts');
  assert.equal((await readCatalogSnapshot()).document.availabilityReports, undefined, 'answers are not stored in the catalog');
});

test('the operator sees customer links, edits or publishes them into the catalog and deletes them without a catalog write', async t => {
  const h = setup(t, {revision:5,entries:[],collections:[],bundledSyncDisabled:true});
  const {addCustomerLinkDraft} = await h.route('lib/market/catalog-server.ts');
  const {GET,POST} = await h.route('app/api/catalog/route.ts');
  const cookie = h.signIn(owner);
  const kept = await addCustomerLinkDraft(product, extracted);
  const dropped = await addCustomerLinkDraft({...product,sourceUrl:'https://www.hoka.com/products/other'}, {...extracted,sourceUrl:'https://www.hoka.com/products/other'});
  const view = (await (await h.call(GET,{url:'/api/catalog?admin=1',cookie})).json()).document;
  assert.equal(view.revision, 5);
  assert.deepEqual(view.entries.map(entry => [entry.id,entry.origin,entry.queueState]).sort(), [[dropped.id,'customer-link','queued'],[kept.id,'customer-link','queued']].sort());

  const head = catalogHead(h);
  const deleted = await h.call(POST,{url:'/api/catalog',method:'POST',cookie,body:{revision:5,command:{kind:'delete-drafts',ids:[dropped.id]}}});
  assert.equal(deleted.status, 200);
  assert.deepEqual((await deleted.json()).document.entries.map(entry => entry.id), [kept.id]);
  assert.equal(catalogHead(h), head);
  assert.deepEqual(links(h).map(row => row.id), [kept.id]);

  const entry = view.entries.find(item => item.id === kept.id);
  const edited = await h.call(POST,{url:'/api/catalog',method:'POST',cookie,body:{revision:5,command:{kind:'edit',id:kept.id,draft:{...entry.draft,name:'Signal shoes · edited'}}}});
  assert.equal(edited.status, 200);
  const {document} = await edited.json();
  assert.equal(document.revision, 6);
  assert.equal(document.entries.length, 1);
  assert.equal(document.entries[0].id, kept.id);
  assert.equal(document.entries[0].origin, 'customer-link');
  assert.equal(document.entries[0].draft.name, 'Signal shoes · edited');
  assert.deepEqual(links(h), [], 'the link now lives in the catalog');
  const published = await h.call(POST,{url:'/api/catalog',method:'POST',cookie,body:{revision:6,command:{kind:'publish',ids:[kept.id]}}});
  assert.equal(published.status, 200);
  assert.ok((await published.json()).document.entries[0].published);
});

test('waiting customer drafts and stored answers move out of an older catalog document once', async t => {
  const waiting = {...draft('https://www.hoka.com/products/waiting'),reviewReasons:['Добавлен после запроса покупателя — проверьте источник и опубликуйте вручную.']};
  const card = draft();
  const report = {id:'legacy-report',productId:'card',sourceUrl,answer:'unavailable',reporterId:buyer.userId,createdAt:Date.now()-10};
  const h = setup(t, {revision:7,collections:[],bundledSyncDisabled:true,availabilityReports:[report],entries:[
    {id:'card',draft:card,published:card,queueState:'published'},
    {id:'customer-waiting',draft:waiting,createdAt:100,origin:'customer-link',queueState:'queued'},
    {id:'customer-hidden',draft:draft('https://www.hoka.com/products/hidden'),origin:'customer-link',queueState:'archived'},
  ]});
  const {moveCustomerSignalsOutOfCatalog,readCatalogSnapshot,readCatalog} = await h.route('lib/market/catalog-server.ts');
  assert.deepEqual(await moveCustomerSignalsOutOfCatalog(), {links:1,reports:1});
  const {document} = await readCatalogSnapshot();
  assert.equal(document.revision, 8);
  assert.deepEqual(document.entries.map(entry => entry.id), ['card','customer-hidden'], 'a draft the operator hid stays');
  assert.equal(document.availabilityReports, undefined);
  assert.deepEqual(links(h).map(row => [row.id,row.source_url,row.created_at]), [['customer-waiting','https://www.hoka.com/products/waiting',100]]);
  assert.deepEqual(reports(h).map(row => [row.id,row.resolved_at]), [['legacy-report',null]]);
  assert.deepEqual((await readCatalog()).document.availabilityReports, [report], 'writers still see the open answer');
  assert.deepEqual(await moveCustomerSignalsOutOfCatalog(), {links:0,reports:0});
  assert.equal((await readCatalogSnapshot()).document.revision, 8);
});
