import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {extractDevicePage, devicePageWarning, maxDevicePageChars, UnsupportedStoreError} from '../lib/importer/fetch.ts';
import {bookmarkletHref, packDevicePage, unpackDevicePage, deliverDevicePage, expectDevicePage, takeDevicePage} from '../lib/market/device-page.ts';
import {requestImport} from '../lib/market/import-client.ts';

const sephoraUrl = 'https://www.sephora.com/product/mini-lwcss-duo-P520118?skuId=2998839';
const sephoraPage = '<script id="linkStore" type="text/json">' + JSON.stringify({page: {product: {productId: 'P520118',
  productDetails: {displayName: 'Mini Eyeshadow Stick Duo', brand: {displayName: 'Bobbi Brown'}}, parentCategory: {displayName: 'Eyeshadow'},
  currentSku: {skuId: '2998839', size: '2 x 0.5 g', listPrice: '$17.50', isOutOfStock: false, skuImages: {imageUrl: 'https://www.sephora.com/productimages/sku/s2998839-main-zoom.jpg'}}}}}) + '</script>';

test('a device-read page is extracted on the server as a prefill to confirm, never as a checked quote', () => {
  const read = extractDevicePage(sephoraUrl, sephoraPage);
  assert.equal(read.kind, 'device');
  assert.equal(read.partial.price, 17.5);
  assert.equal(read.partial.currency, 'USD');
  assert.equal(read.partial.warnings[0], devicePageWarning);
  // The device met the wall too: nothing is read from it.
  const walled = extractDevicePage(sephoraUrl, '<html><head><title>Access Denied</title></head><body>Access Denied</body></html>');
  assert.equal(walled.kind, 'blocked');
  assert.equal(walled.partial.price, undefined);
  // Only stores on the list, never a page larger than the cap, and stores Atlas never reads stay hand-filled.
  assert.throws(() => extractDevicePage('https://evil.example.com/product/1', sephoraPage), UnsupportedStoreError);
  assert.equal(extractDevicePage(sephoraUrl, 'x'.repeat(maxDevicePageChars + 1)).kind, 'response');
  assert.equal(extractDevicePage('https://www.columbia.com/p/jacket-1476671.html', sephoraPage).kind, 'manual');
});

test('POST /api/import/device answers the prefilled form, same-origin only, and caches nothing', async t => {
  const h = routeHarness({});
  t.after(() => h.db.sqlite.close());
  const {POST} = await h.route('app/api/import/device/route.ts');
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('the device route never contacts the store'); });
  const answer = await h.call(POST, {method: 'POST', url: '/api/import/device', body: {url: sephoraUrl, html: sephoraPage}});
  assert.equal(answer.status, 422);
  const data = await answer.json();
  assert.equal(data.fromDevice, true);
  assert.equal(data.orderByHand, true);
  assert.equal(data.manualEntryAvailable, true);
  assert.equal(data.price, 17.5);
  assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_import_cache').get().n, 0);
  const foreign = await h.call(POST, {method: 'POST', url: '/api/import/device', body: {url: sephoraUrl, html: sephoraPage}, origin: 'https://www.sephora.com'});
  assert.equal(foreign.status, 403);
  await h.settle();
});

test('the bookmarklet packs the page into the fragment the receiver unpacks', async () => {
  const href = bookmarkletHref('https://atlasmarket.uz');
  assert.match(href, /^javascript:/);
  const code = decodeURIComponent(href.slice('javascript:'.length));
  let opened = '';
  const done = new Promise(resolve => {
    const location = {get href() { return sephoraUrl; }, set href(value) { opened = value; resolve(); }};
    const document = {documentElement: {outerHTML: sephoraPage}, querySelectorAll: () => []};
    new Function('document', 'location', 'alert', code)(document, location, message => { throw new Error(message); });
  });
  await done;
  const address = new URL(opened);
  assert.equal(address.origin + address.pathname, 'https://atlasmarket.uz/order-by-link');
  assert.equal(address.searchParams.get('url'), sephoraUrl);
  const page = await unpackDevicePage(address.hash.slice('#atlas-page='.length));
  assert.deepEqual(page, {url: sephoraUrl, html: sephoraPage});
  assert.equal(await unpackDevicePage('not-a-packed-page!'), undefined);
  assert.equal(await unpackDevicePage(await packDevicePage('http://www.sephora.com/x', 'x')), undefined, 'only https pages');
});

test('a failed server import of a walled store is prefilled from the device; other answers stay as they are', async () => {
  const calls = [];
  const fetcher = async (path, init) => {
    calls.push(path);
    if (path === '/api/import') return Response.json({sourceUrl: sephoraUrl, warnings: [], orderByHand: true, manualEntryAvailable: true}, {status: 422});
    assert.equal(path, '/api/import/device');
    assert.equal(JSON.parse(init.body).html, sephoraPage);
    return Response.json({sourceUrl: sephoraUrl, price: 17.5, currency: 'USD', warnings: [], fromDevice: true, orderByHand: true}, {status: 422});
  };
  const response = await requestImport({url: sephoraUrl}, {fetcher, devicePage: async () => sephoraPage});
  assert.equal((await response.json()).price, 17.5);
  assert.deepEqual(calls, ['/api/import', '/api/import/device']);

  // A link problem or a store Atlas never reads is not sent to the device route; no device page, no second call.
  for (const body of [{errorKind: 'link', orderByHand: true}, {manualStore: true, orderByHand: true}]) {
    calls.length = 0;
    const answer = await requestImport({url: sephoraUrl}, {fetcher: async path => { calls.push(path); return Response.json({...body, warnings: []}, {status: 422}); }, devicePage: async () => sephoraPage});
    assert.equal(answer.status, 422);
    assert.deepEqual(calls, ['/api/import']);
  }
  calls.length = 0;
  await requestImport({url: sephoraUrl}, {fetcher, devicePage: async () => undefined});
  assert.deepEqual(calls, ['/api/import']);
});

test('a page handed over by the bookmarklet waits for the import of the same link only', async () => {
  expectDevicePage();
  const waiting = takeDevicePage(sephoraUrl + '&icid2=x', 2000);
  deliverDevicePage(sephoraUrl, sephoraPage);
  assert.equal(await waiting, sephoraPage);
  assert.equal(await takeDevicePage('https://www.sephora.com/product/other-P1', 10), undefined);
});
