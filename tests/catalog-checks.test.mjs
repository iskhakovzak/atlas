import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {importDraft} from '../lib/market/catalog-editor.ts';
import {catalogCheckFlushAge,catalogCheckNeedsWrite,catalogCheckOf,catalogContentFingerprint,withCatalogChecks} from '../lib/market/catalog-checks.ts';
import {tariff} from '../lib/market/domain.ts';

// Store checks that find a card unchanged are recorded apart from the catalog (8 December 2026, migration 0030).
const hour = 3_600_000;
const owner = {userId:'email:owner@atlas.test',email:'owner@atlas.test'};
const sourceUrl = 'https://www.hoka.com/products/check-fixture';
const image = 'https://cdn.shopify.com/check.jpg';
const card = (checkedAt = 1000) => {
  const draft = importDraft({sourceUrl,title:'Check shoes',image,images:[image],currency:'USD',price:35,warnings:[],variantsComplete:true,
    variants:[{id:'1',label:'8',price:35,available:true,availabilityKnown:true,image}]},[],'США',checkedAt);
  return {id:'card',draft,published:draft,queueState:'published'};
};

test('the content fingerprint ignores only check bookkeeping', () => {
  const entry = card();
  const checked = {...entry,refresh:{status:'available',lastAttemptAt:5},draft:{...entry.draft,checkedAt:9,lastCheckError:'x'},published:{...entry.published,checkedAt:9}};
  assert.equal(catalogContentFingerprint(checked), catalogContentFingerprint(entry));
  assert.notEqual(catalogContentFingerprint({...entry,draft:{...entry.draft,price:36}}), catalogContentFingerprint(entry));
  assert.notEqual(catalogContentFingerprint({...entry,published:undefined}), catalogContentFingerprint(entry));
  assert.equal(catalogContentFingerprint({...entry,autoHiddenAt:undefined,publishedAt:7,draft:{...entry.draft,reviewReasons:[]}}), catalogContentFingerprint(entry));
  assert.notEqual(catalogContentFingerprint({...entry,draft:{...entry.draft,reviewReasons:['Проверьте']}}), catalogContentFingerprint(entry));
});

test('check-to-check noise does not change the fingerprint; prices, stock and new warnings do', () => {
  // 9–10 December 2026: eBay adidas cards alternated between the brand's photos and eBay's, and the seller line
  // counted one more review: each scheduled check rewrote the 0.8 MB catalog (536 copies a day).
  const base = card();
  const withNoise = (entry, photo, reviews, quantity) => {
    const side = draft => ({...draft,image:photo,images:[photo],colorwayImages:[{color:'Black',images:[photo]}],
      warnings:[`Продавец eBay: adidas_official, положительных отзывов 99,9 %, всего отзывов ${reviews}`],
      variants:draft.variants.map(variant => ({...variant,image:photo,images:[photo],quantity}))});
    return {...entry,draft:side(entry.draft),published:side(entry.published)};
  };
  const before = withNoise(base, 'https://assets.adidas.com/a.jpg', 179, 40);
  assert.equal(catalogContentFingerprint(withNoise(base, 'https://i.ebayimg.com/b.jpg', 180, 37)), catalogContentFingerprint(before));
  assert.equal(catalogContentFingerprint(withNoise(base, 'https://i.ebayimg.com/b.jpg', '1 024', 12)), catalogContentFingerprint(withNoise(base, 'https://x/c.jpg', '2 048', 90)));
  assert.notEqual(catalogContentFingerprint(withNoise(base, 'https://assets.adidas.com/a.jpg', 179, 3)), catalogContentFingerprint(before), 'a small stock count is shown exactly');
  assert.equal(catalogContentFingerprint(withNoise(base, 'https://assets.adidas.com/a.jpg', 179, 8)), catalogContentFingerprint(withNoise(base, 'https://assets.adidas.com/a.jpg', 179, 10)), '10 → 8 units is not a rewrite (10.12.2026)');
  assert.notEqual(catalogContentFingerprint(withNoise(base, 'https://assets.adidas.com/a.jpg', 179, 5)), catalogContentFingerprint(withNoise(base, 'https://assets.adidas.com/a.jpg', 179, 6)));
  const soldOut = {...before,draft:{...before.draft,variants:before.draft.variants.map(variant => ({...variant,available:false}))}};
  assert.notEqual(catalogContentFingerprint(soldOut), catalogContentFingerprint(before));
  const pricier = {...before,published:{...before.published,variants:before.published.variants.map(variant => ({...variant,price:36}))}};
  assert.notEqual(catalogContentFingerprint(pricier), catalogContentFingerprint(before));
  const warned = {...before,draft:{...before.draft,warnings:[...before.draft.warnings,'Нет доставки в Узбекистан']}};
  assert.notEqual(catalogContentFingerprint(warned), catalogContentFingerprint(before));
});

test('newer check records lay over the stored catalog without changing it', () => {
  const stored = {revision:3,collections:[],entries:[card(1000)]};
  const after = {...card(5000),refresh:{status:'available',lastAttemptAt:5000,lastSuccessAt:5000,nextCheckAt:9000}};
  const record = catalogCheckOf(after);
  const view = withCatalogChecks(stored, new Map([['card',record]]));
  assert.equal(view.entries[0].refresh.nextCheckAt, 9000);
  assert.equal(view.entries[0].draft.checkedAt, 5000);
  assert.equal(view.entries[0].published.checkedAt, 5000);
  assert.equal(stored.entries[0].refresh, undefined);
  assert.equal(stored.entries[0].draft.checkedAt, 1000);
  // A card the editor changed since keeps its own dates; an equal attempt in the document wins.
  const edited = {...stored,entries:[{...card(1000),draft:{...card(1000).draft,name:'Edited'}}]};
  assert.equal(withCatalogChecks(edited, new Map([['card',record]])).entries[0].draft.checkedAt, 1000);
  const absorbed = {...stored,entries:[{...card(1000),refresh:{...after.refresh},draft:{...card(1000).draft}}]};
  const failed = catalogCheckOf({...after,draft:{...after.draft,lastCheckError:'Магазин не ответил'}});
  assert.equal(withCatalogChecks(absorbed, new Map([['card',failed]])).entries[0].draft.lastCheckError, undefined);
  assert.equal(withCatalogChecks(stored, new Map()), stored);
});

test('a check run rewrites the catalog only for a changed card or an old public date', () => {
  const now = 100 * hour;
  const stored = {revision:1,collections:[],entries:[card(now - 25 * hour)]};
  const same = {revision:2,collections:[],entries:[{...card(now),refresh:{status:'available',lastAttemptAt:now}}]};
  assert.equal(catalogCheckNeedsWrite(stored, same, ['card'], now), false);
  const repriced = {revision:2,collections:[],entries:[{...same.entries[0],published:{...same.entries[0].published,price:30}}]};
  assert.equal(catalogCheckNeedsWrite(stored, repriced, ['card'], now), true);
  const old = {revision:1,collections:[],entries:[card(now - catalogCheckFlushAge)]};
  assert.equal(catalogCheckNeedsWrite(old, same, ['card'], now), true, 'the confirmed date is written out once it is 36 hours behind');
  assert.equal(catalogCheckNeedsWrite(old, same, [], now), true, 'an older confirmation from an earlier run counts too');
});

function storeFixture(t) {
  const requests = [];
  const state = {price:4200};
  t.mock.method(globalThis,'fetch',async input => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push(url);
    if (url === sourceUrl + '.js') return Response.json({handle:'check-fixture',title:'Check shoes',vendor:'HOKA',options:[{name:'Size'}],images:[image],
      variants:[{id:1,title:'8',option1:'8',price:state.price,available:true}]});
    return new Response('<html><head><meta property="og:title" content="Check shoes"><script src="https://cdn.shopify.com/s/files/theme.js"></script><script>Shopify.shop = "hoka-us.myshopify.com"; Shopify.currency = {"active":"USD","rate":"1.0"};</script></head></html>',{headers:{'Content-Type':'text/html'}});
  });
  return state;
}

test('scheduled checks of an unchanged card write check records, and the catalog only when it is due or changed', async t => {
  const h = routeHarness();
  t.after(() => h.db.sqlite.close());
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('catalog',?,?,?)").run(JSON.stringify({revision:1,entries:[],collections:[],bundledSyncDisabled:true}),Date.now(),owner.userId);
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,?)").run(JSON.stringify({...tariff,fxSource:'manual'}),Date.now(),owner.userId);
  const store = storeFixture(t);
  const {POST,GET} = await h.route('app/api/catalog/route.ts');
  const cookie = h.signIn(owner);
  const imported = await h.call(POST,{url:'/api/catalog',method:'POST',cookie,body:{revision:1,command:{kind:'import',url:sourceUrl,collectionIds:[],country:'США'}}});
  assert.equal(imported.status, 200);
  const {importedId} = await imported.json();
  const {refreshDueCatalog} = await h.route('lib/market/catalog-refresh.ts');
  const {readCatalog,readCatalogSnapshot} = await h.route('lib/market/catalog-server.ts');
  const head = () => h.db.sqlite.prepare("SELECT value FROM market_settings WHERE key='catalog'").get().value;
  const writes = () => h.db.sqlite.prepare("SELECT count(*) AS n FROM market_audit_events WHERE action='catalog.refresh.scheduled'").get().n;
  const t0 = (await readCatalogSnapshot()).document.entries[0].published.checkedAt;
  const before = head();

  const first = await refreshDueCatalog(t0 + 25 * hour, globalThis.fetch);
  assert.deepEqual([first.checked,first.available], [1,1]);
  assert.equal(head(), before, 'an unchanged card does not rewrite the catalog');
  assert.equal(writes(), 0);
  const stored = (await readCatalogSnapshot()).document.entries[0];
  assert.equal(stored.published.checkedAt, t0);
  const merged = (await readCatalog()).document.entries[0];
  assert.equal(merged.refresh.lastAttemptAt, t0 + 25 * hour);
  assert.equal(merged.refresh.nextCheckAt, t0 + 49 * hour);
  assert.equal(merged.published.checkedAt, t0 + 25 * hour);
  assert.equal(merged.publishedAt, t0 + 25 * hour, 'the publication time a check renews travels with the record');
  assert.equal(stored.publishedAt < t0 + hour, true);
  const view = (await (await h.call(GET,{url:'/api/catalog?admin=1',cookie})).json()).document;
  assert.equal(view.entries.find(entry => entry.id === importedId).refresh.status, 'available');
  assert.equal(view.revision, (await readCatalogSnapshot()).document.revision, 'the operator revision does not move');

  assert.equal((await refreshDueCatalog(t0 + 26 * hour, globalThis.fetch)).selected, 0, 'the next check waits a day');

  const due = await refreshDueCatalog(t0 + 50 * hour, globalThis.fetch);
  assert.equal(due.available, 1);
  assert.notEqual(head(), before, 'an old public date is written out');
  assert.equal(writes(), 1);
  assert.equal((await readCatalogSnapshot()).document.entries[0].published.checkedAt, t0 + 50 * hour);

  store.price = 3900;
  const afterFlush = head();
  await refreshDueCatalog(t0 + 75 * hour, globalThis.fetch);
  assert.notEqual(head(), afterFlush, 'a new price is written at once');
  assert.equal((await readCatalogSnapshot()).document.entries[0].published.price, 39);
  assert.equal(writes(), 2);

  // A failed store read only records the failure and the retry; the stored card stays as it was.
  store.price = undefined;
  const beforeFailure = head();
  t.mock.method(globalThis,'fetch',async () => new Response('busy',{status:503}));
  const failed = await refreshDueCatalog(t0 + 100 * hour, globalThis.fetch);
  assert.equal(failed.failed, 1);
  assert.equal(head(), beforeFailure);
  const retry = (await readCatalog()).document.entries[0];
  assert.equal(retry.refresh.status, 'failed');
  assert.equal(retry.refresh.nextCheckAt, t0 + 101 * hour);
  assert.ok(retry.draft.lastCheckError);
  assert.ok(retry.published, 'a failed read never hides a card');
});

test('check records of removed cards are pruned', async t => {
  const h = routeHarness();
  t.after(() => h.db.sqlite.close());
  const {pruneCatalogChecks} = await h.route('lib/market/catalog-checks-server.ts');
  const insert = h.db.sqlite.prepare('INSERT INTO market_catalog_checks (entry_id,state,checked_at) VALUES (?,?,?)');
  insert.run('card','{}',1);insert.run('gone','{}',1);
  assert.equal(await pruneCatalogChecks({revision:1,collections:[],entries:[card()]}), 1);
  assert.deepEqual(h.db.sqlite.prepare('SELECT entry_id FROM market_catalog_checks').all().map(row => row.entry_id), ['card']);
});
