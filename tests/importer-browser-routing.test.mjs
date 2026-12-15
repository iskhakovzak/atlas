import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {canonicalProductUrl, sourceProductIds} from '../lib/importer/source-identity.ts';

const gateway = 'https://gateway.example.com/v1/fetch';
const oldUsProxy = 'https://us-proxy.example.com/v1/fetch';
const residential = 'https://residential.example.com/v1/fetch';
const fixtureSecret = 'fixture-secret'.padEnd(32, 'x');
const products = [
  'https://www2.hm.com/en_us/productpage.1356455002.html',
  'https://www.farfetch.com/shopping/men/new-balance-fuelcell-rebel-v5-lightweight-breathable-speed-rebound-running-sneakers-item-31580292.aspx?lang=en-US&size=14',
  'https://www.macys.com/shop/product/tommy-hilfiger-mens-quartz-silver-tone-stainless-steel-bracelet-watch-42mm?ID=19678512',
];

function proxyReply(status) {
  return Response.json({
    version: 1,
    status,
    headers: {contentType: 'text/html'},
    engine: 'browser',
    body: status === 200 ? Buffer.from('<title>Fixture product</title>').toString('base64') : '',
  });
}

test('the checked browser storefronts stay on the configured gateway after an upstream failure', async t => {
  const harness = routeHarness({
    ATLAS_TASHKENT_PROXY_URL: gateway,
    ATLAS_TASHKENT_PROXY_SECRET: fixtureSecret,
    ATLAS_IMPORT_PROXY_URL: oldUsProxy,
    ATLAS_IMPORT_PROXY_SECRET: fixtureSecret,
  });
  t.after(() => harness.db.sqlite.close());
  const {merchantRequest} = await harness.route('lib/importer/worker-fetch.ts');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const {url, engine} = JSON.parse(init.body);
    calls.push({endpoint: String(input), url, engine});
    return proxyReply(calls.length % 2 === 1 ? 504 : 200);
  });

  for (const url of products) {
    assert.equal((await merchantRequest(url)).status, 504);
    const found = await merchantRequest(url);
    assert.equal(found.status, 200);
    assert.equal(found.headers.get('x-atlas-route'), 'tashkent');
    assert.equal(await found.text(), '<title>Fixture product</title>');
  }
  assert.deepEqual(calls, products.flatMap(url => [
    {endpoint: gateway, url, engine: 'auto'},
    {endpoint: gateway, url, engine: 'auto'},
  ]));
});

test('a configured residential fallback does not prevent retrying a recovered product gateway', async t => {
  const harness = routeHarness({
    ATLAS_TASHKENT_PROXY_URL: gateway,
    ATLAS_TASHKENT_PROXY_SECRET: fixtureSecret,
    ATLAS_IMPORT_PROXY_URL: oldUsProxy,
    ATLAS_IMPORT_PROXY_SECRET: fixtureSecret,
    ATLAS_RESIDENTIAL_PROXY_URL: residential,
    ATLAS_RESIDENTIAL_PROXY_SECRET: fixtureSecret,
  });
  t.after(() => harness.db.sqlite.close());
  const {merchantRequest} = await harness.route('lib/importer/worker-fetch.ts');
  const endpoints = [];
  t.mock.method(globalThis, 'fetch', async input => {
    endpoints.push(String(input));
    return proxyReply(endpoints.length === 1 ? 504 : 200);
  });

  const url = products[1];
  assert.equal((await merchantRequest(url)).headers.get('x-atlas-route'), 'residential');
  assert.equal((await merchantRequest(url)).headers.get('x-atlas-route'), 'tashkent');
  assert.deepEqual(endpoints, [gateway, residential, gateway]);
});

test('the specialized routing does not change Farfetch and Macy’s listing pages', async t => {
  const harness = routeHarness({
    ATLAS_TASHKENT_PROXY_URL: gateway,
    ATLAS_TASHKENT_PROXY_SECRET: fixtureSecret,
    ATLAS_IMPORT_PROXY_URL: oldUsProxy,
    ATLAS_IMPORT_PROXY_SECRET: fixtureSecret,
  });
  t.after(() => harness.db.sqlite.close());
  const {merchantRequest} = await harness.route('lib/importer/worker-fetch.ts');
  const endpoints = [];
  t.mock.method(globalThis, 'fetch', async input => {
    endpoints.push(String(input));
    return proxyReply(String(input) === gateway ? 403 : 200);
  });

  for (const url of ['https://www.farfetch.com/shopping/men/items.aspx', 'https://www.macys.com/shop/mens-clothing']) {
    assert.equal((await merchantRequest(url)).headers.get('x-atlas-route'), 'us-vps');
  }
  assert.deepEqual(endpoints, [gateway, oldUsProxy, gateway, oldUsProxy]);
});

test('Macy’s removes recommendation attribution while preserving the item and its options', () => {
  const url = products[2] + '&tdp=cm_app~Similar%2Bitems&swatchColor=Silver&size=42';
  assert.equal(canonicalProductUrl(url), products[2] + '&size=42&swatchColor=Silver');
  assert(sourceProductIds(url).has('19678512'));
  assert.equal(canonicalProductUrl('https://www.macys.com/shop/sale?tdp=other'), 'https://www.macys.com/shop/sale?tdp=other');
  assert.equal(canonicalProductUrl('https://www.farfetch.com/shopping/men/shoes?tdp=other'), 'https://www.farfetch.com/shopping/men/shoes?tdp=other');
});

test('the import API requests the cleaned Macy’s item and rejects a redirect to a different item', async t => {
  const harness = routeHarness({ATLAS_TASHKENT_PROXY_URL: gateway, ATLAS_TASHKENT_PROXY_SECRET: fixtureSecret});
  t.after(() => harness.db.sqlite.close());
  const {POST} = await harness.route('app/api/import/route.ts');
  const exact = products[2];
  const second = exact.replace('19678512', '19678513');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    assert.equal(String(input), gateway);
    const {url} = JSON.parse(init.body);
    calls.push(url);
    if (url === second) {
      return Response.json({version: 1, status: 302, headers: {location: exact}, engine: 'browser', body: ''});
    }
    assert.equal(url, exact);
    const product = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      url: exact,
      sku: '19678512',
      name: 'Fixture silver-tone watch',
      image: 'https://slimages.macysassets.com/is/image/MCY/fixture-watch',
      offers: {'@type': 'Offer', price: 80.5, priceCurrency: 'USD'},
    };
    const html = '<script type="application/ld+json">' + JSON.stringify(product) + '</script>';
    return Response.json({
      version: 1, status: 200, headers: {contentType: 'text/html'}, engine: 'browser',
      body: Buffer.from(html).toString('base64'),
    });
  });
  const importUrl = url => harness.call(POST, {method: 'POST', url: '/api/import', body: {url, fresh: true}});

  const positive = await importUrl(exact + '&tdp=cm_app~zPDP_ZONE_A~Similar%2Bitems');
  assert.equal(positive.status, 200);
  const data = await positive.json();
  assert.equal(data.sourceUrl, exact);
  assert.equal(data.price, 80.5);
  assert.equal(data.currency, 'USD');
  const negative = await importUrl(second + '&tdp=cm_app~zPDP_ZONE_A');
  assert.equal(negative.status, 422);
  assert.deepEqual(calls, [exact, second]);
  await harness.settle();
});

test('Sephora US stays on the gateway: no direct VPS request, no US proxy, no five-minute skip after a gateway failure', async t => {
  const harness = routeHarness({
    ATLAS_TASHKENT_PROXY_URL: gateway,
    ATLAS_TASHKENT_PROXY_SECRET: fixtureSecret,
    ATLAS_IMPORT_PROXY_URL: oldUsProxy,
    ATLAS_IMPORT_PROXY_SECRET: fixtureSecret,
  });
  t.after(() => harness.db.sqlite.close());
  const {merchantRequest} = await harness.route('lib/importer/worker-fetch.ts');
  const url = 'https://www.sephora.com/product/mini-lwcss-duo-P520118?skuId=2998839';
  const endpoints = [];
  t.mock.method(globalThis, 'fetch', async input => {
    endpoints.push(String(input));
    // 30.11.2026: the gateway connection failed once; the old ladder then asked the store directly from the VPS (Akamai 403).
    if (endpoints.length === 1) throw new TypeError('fetch failed');
    if (String(input) !== gateway) return new Response('<title>Access Denied</title>', {status: 403, headers: {'content-type': 'text/html'}});
    return proxyReply(200);
  });
  // The ladder reports the unreachable gateway as its own error, with the network failure as the cause.
  await assert.rejects(merchantRequest(url), error => error.cause instanceof TypeError && /tashkent:unreachable/.test(error.message));
  const found = await merchantRequest(url);
  assert.equal(found.status, 200);
  assert.equal(found.headers.get('x-atlas-route'), 'tashkent');
  assert.deepEqual(endpoints, [gateway, gateway], 'only the gateway is asked, and asked again at once');
});

test('a gateway failure on Sephora is a retried network error, never "the store blocked it"', async t => {
  const harness = routeHarness({ATLAS_TASHKENT_PROXY_URL: gateway, ATLAS_TASHKENT_PROXY_SECRET: fixtureSecret, ATLAS_IMPORT_PROXY_URL: oldUsProxy, ATLAS_IMPORT_PROXY_SECRET: fixtureSecret});
  t.after(() => harness.db.sqlite.close());
  const {merchantRequest} = await harness.route('lib/importer/worker-fetch.ts');
  const {fetchProduct} = await import('../lib/importer/fetch.ts');
  const page = '<script id="linkStore" type="text/json">' + JSON.stringify({page: {product: {productId: 'P520118', productDetails: {displayName: 'Fixture Duo', brand: {displayName: 'Fixture'}}, parentCategory: {displayName: 'Eyeshadow'}, currentSku: {skuId: '2998839', size: '2 x 0.5 g', listPrice: '$17.50', isOutOfStock: false, skuImages: {imageUrl: 'https://www.sephora.com/productimages/sku/s2998839-main-zoom.jpg'}}}}}) + '</script>';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async input => {
    assert.equal(String(input), gateway);
    calls++;
    if (calls === 1) return Response.json({version: 1, status: 502, attempts: ['browser:error', 'fetch:403:http-403'], headers: {contentType: 'text/plain'}, body: ''});
    return Response.json({version: 1, status: 200, engine: 'browser', attempts: ['browser:200'], headers: {contentType: 'text/html'}, body: Buffer.from(page).toString('base64')});
  });
  const product = await fetchProduct('https://www.sephora.com/product/mini-lwcss-duo-P520118?skuId=2998839', merchantRequest);
  assert.equal(calls, 2);
  assert.equal(product.price, 17.5);
});

test('US VPS replaces the retired proxy for a public store when the PC times out, keeping redirects manual', async t => {
  const h = routeHarness({
    ATLAS_US_VPS_FALLBACK:'1', ATLAS_TASHKENT_PROXY_URL:gateway, ATLAS_TASHKENT_PROXY_SECRET:fixtureSecret,
    ATLAS_IMPORT_PROXY_URL:oldUsProxy, ATLAS_IMPORT_PROXY_SECRET:fixtureSecret,
  });
  t.after(()=>h.db.sqlite.close());
  const {merchantRequest}=await h.route('lib/importer/worker-fetch.ts');
  const calls=[];
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    calls.push(String(input));
    if (String(input)===gateway) throw new DOMException('timeout','TimeoutError');
    assert.equal(init.redirect,'manual');
    assert.equal(init.credentials,'omit');
    return new Response('store page');
  });
  const url='https://www.apple.com/shop/buy-iphone';
  const result=await merchantRequest(url);
  assert.deepEqual(calls,[gateway,url]);
  assert.equal(result.headers.get('x-atlas-egress'),'direct');
  assert.equal(result.headers.get('x-atlas-route'),'us-vps');
  assert.equal(await result.text(),'store page');
});

test('US VPS fallback leaves browser-only, location-specific and private requests on their original routes', async t => {
  const h=routeHarness({
    ATLAS_US_VPS_FALLBACK:'1', ATLAS_TASHKENT_PROXY_URL:gateway, ATLAS_TASHKENT_PROXY_SECRET:fixtureSecret,
    ATLAS_IMPORT_PROXY_URL:oldUsProxy, ATLAS_IMPORT_PROXY_SECRET:fixtureSecret,
  });
  t.after(()=>h.db.sqlite.close());
  const {merchantRequest}=await h.route('lib/importer/worker-fetch.ts');
  const calls=[];
  t.mock.method(globalThis,'fetch',async input=>{
    calls.push(String(input));
    return proxyReply(String(input)===gateway?403:200);
  });
  await merchantRequest(products[0]);
  assert.deepEqual(calls.splice(0),[gateway]);
  for (const [url,init] of [
    ['https://www.amazon.com/dp/B09XS7JWHH',{}],
    ['https://www.apple.com/shop/',{headers:{cookie:'a=b'}}],
    ['https://www.gap.com/',{headers:{authorization:'fixture'}}],
    ['https://www.zara.com/',{method:'POST',body:'fixture'}],
  ]) {
    await merchantRequest(url,init);
    assert.deepEqual(calls.splice(0),[gateway,oldUsProxy],url);
  }
});
