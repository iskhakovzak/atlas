import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchProduct, ManualEntryFallbackError, linkPartial, pagePartial, describeImportDiagnostic} from '../lib/importer/fetch.ts';
import {extractHm, hmRequest} from '../lib/importer/hm.ts';
import {createRouteMemory, withMerchantRoutes, MerchantRoutesError} from '../lib/importer/route-ladder.ts';
import {directRetryAllowed, withDirectFallback} from '../lib/importer/egress.ts';
import {ebayItemLink, expandShortLink, isShortLink, linkFromText, normalizeImportLink, unwrapRedirectLink} from '../lib/importer/short-links.ts';
import {classifyImportError} from '../lib/market/import-monitor.ts';
import {shopifyEndpoints} from '../lib/importer/shopify.ts';
import {isSupportedStoreHost} from '../lib/importer/stores.ts';

// 30 November 2026: imports that timed out, hit a dead route or a share link (fix/import-timeouts).

const json = value => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json'}});
const hit = (id, colorName, sizes, prices = [{priceType: 'redPrice', price: 8.99, formattedPrice: '$8.99'}, {priceType: 'whitePrice', price: 9.99, formattedPrice: '$9.99'}]) => ({
  id, productName: 'Cotton T-Shirt with Printed Motif', brandName: 'H&M', colorName, prices, sizes,
  productImage: `https://image.hm.com/assets/hm/${id}.jpg`, modelImage: `https://image.hm.com/assets/hm/${id}-model.jpg`,
  availability: {stockState: 'Available'}, mainCatCode: 'kids_boys_clothing_tshirtsshirts_tshirts',
});
const hmPayload = {searchHits: {productList: [
  hit('1340783016', 'Dusty blue/Mickey Mouse', [{id: '006', label: '1½-2Y', stock: 0}, {id: '007', label: '2-4Y', stock: 2}]),
  hit('1340783002', 'White/Minecraft', [{id: '008', label: '4-6Y', stock: 2}]),
  hit('9999999001', 'Recommendation', [{id: '001', label: 'M', stock: 2}]),
]}};
const helpers = {safeImage: value => typeof value === 'string' && value.startsWith('https://') ? value : undefined, inferCategory: () => 'Одежда', declarationFor: () => 'Футболка'};

test('H&M product links read the public search service by product code', () => {
  const request = hmRequest(new URL('https://www2.hm.com/en_us/productpage.1340783016.html'));
  assert.equal(request.api.hostname, 'api.hm.com');
  assert.equal(request.api.pathname, '/search-services/v1/en_us/search/resultpage');
  assert.equal(request.api.searchParams.get('query'), '1340783');
  assert.equal(request.currency, 'USD');
  assert.equal(hmRequest(new URL('https://www2.hm.com/en_us/productpage.1340783016.html')).article, '1340783016');
  // Unknown locale (currency not fixed by the path) and other pages are left to the page path.
  assert.equal(hmRequest(new URL('https://www2.hm.com/xx_yy/productpage.1340783016.html')), undefined);
  assert.equal(hmRequest(new URL('https://www2.hm.com/en_us/men/products/view-all.html')), undefined);
  assert.ok(isSupportedStoreHost('api.hm.com'));
});

test('H&M search hits become every colour and size of the linked product, with its prices and stock', () => {
  const source = 'https://www2.hm.com/en_us/productpage.1340783016.html';
  const product = extractHm(hmPayload, source, hmRequest(new URL(source)), helpers);
  assert.equal(product.title, 'Cotton T-Shirt with Printed Motif');
  assert.equal(product.price, 8.99);
  assert.equal(product.referencePrice, 9.99);
  assert.equal(product.currency, 'USD');
  assert.equal(product.selectedVariantColor, 'Dusty blue/Mickey Mouse');
  assert.equal(product.variants.length, 3, 'the recommendation with another product code is left out');
  assert.deepEqual(product.variants.map(v => [v.id, v.color, v.size, v.available]), [
    ['1340783016006', 'Dusty blue/Mickey Mouse', '1½-2Y', false],
    ['1340783016007', 'Dusty blue/Mickey Mouse', '2-4Y', true],
    ['1340783002008', 'White/Minecraft', '4-6Y', true],
  ]);
  assert.equal(product.variants[2].sourceUrl, 'https://www2.hm.com/en_us/productpage.1340783002.html');
  assert.equal(product.variantsComplete, true);
  // The linked article must be in the answer; a price in another currency is never taken.
  assert.equal(extractHm({searchHits: {productList: [hmPayload.searchHits.productList[1]]}}, source, hmRequest(new URL(source)), helpers), undefined);
  const pounds = {searchHits: {productList: [hit('1340783016', 'Blue', [], [{priceType: 'whitePrice', price: 4.99, formattedPrice: '£4.99'}])]}};
  assert.equal(extractHm(pounds, source, hmRequest(new URL(source)), helpers), undefined);
});

test('an H&M import asks the search service, not the walled page; the page stays the second path', async () => {
  const source = 'https://www2.hm.com/en_us/productpage.1340783016.html';
  const seen = [];
  const product = await fetchProduct(source, async input => { seen.push(new URL(String(input)).hostname); return json(hmPayload); });
  assert.deepEqual(seen, ['api.hm.com']);
  assert.equal(product.method, 'H&M public product data');
  assert.equal(product.variants.length, 3);
  // The service refuses: the product page is read as before.
  const fallback = [];
  await assert.rejects(fetchProduct(source, async input => {
    fallback.push(new URL(String(input)).hostname);
    return new Response('<title>Access Denied</title>', {status: 403, headers: {'content-type': 'text/html'}});
  }), error => error instanceof ManualEntryFallbackError && error.reason === 'blocked');
  assert.deepEqual(fallback.slice(0, 2), ['api.hm.com', 'www2.hm.com']);
});

test('a route whose proxy cannot be reached is skipped by every store for a while, not waited on', async () => {
  let clock = 0;
  const memory = createRouteMemory({downMs: 1000, now: () => clock});
  const calls = [];
  const dead = {name: 'us-vps', fetch: async () => { calls.push('dead'); throw new TypeError('fetch failed'); }};
  const gateway = {name: 'tashkent', fetch: async () => { calls.push('tashkent'); return new Response('<title>Product</title>', {headers: {'content-type': 'text/html'}}); }};
  const ladder = withMerchantRoutes([dead, gateway], 3000, memory);
  assert.equal((await ladder('https://www.gap.com/a')).headers.get('x-atlas-route'), 'tashkent');
  assert.deepEqual(calls.splice(0), ['dead', 'tashkent']);
  const next = await ladder('https://www.zara.com/b');
  assert.deepEqual(calls.splice(0), ['tashkent'], 'another store does not wait on the dead route');
  assert.equal(next.headers.get('x-atlas-routes'), 'us-vps:down tashkent:200');
  clock = 1001;
  await ladder('https://www.zara.com/c');
  assert.deepEqual(calls.splice(0), ['dead', 'tashkent'], 'asked again after the pause');
  // All routes down: all are still asked rather than none.
  memory.transportFailed('us-vps'); memory.transportFailed('tashkent');
  await ladder('https://www.nike.com/d');
  assert.deepEqual(calls.splice(0), ['dead', 'tashkent']);
});

test('a proxy without the store in its list hands over to the next route; route outcomes travel with the error', async () => {
  const listless = {name: 'tashkent', fetch: async () => { throw new Error('Importer proxy rejected the request (400).'); }};
  const direct = {name: 'us-vps', fetch: async () => new Response('{"ok":true}', {headers: {'content-type': 'application/json'}})};
  assert.equal((await withMerchantRoutes([listless, direct])('https://api.hm.com/x')).headers.get('x-atlas-route'), 'us-vps');
  const slow = {name: 'tashkent', fetch: (_url, {signal}) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once: true}))};
  const keepAlive = setInterval(() => {}, 1000);
  try {
    const error = await withMerchantRoutes([slow, {name: 'us-vps', fetch: async () => { throw new TypeError('fetch failed'); }}], 20)('https://www.gap.com/').catch(failure => failure);
    assert.ok(error instanceof MerchantRoutesError);
    assert.equal(error.routes, 'tashkent:timeout us-vps:unreachable');
    assert.equal(error.timedOut, false);
    assert.equal(directRetryAllowed('https://www.gap.com/', undefined, error), true, 'the last route could not be reached: one direct request, as before');
    assert.equal(directRetryAllowed('https://www.gap.com/', undefined, new MerchantRoutesError(['tashkent:timeout', 'us-vps:timeout'], Object.assign(new Error('t'), {name: 'TimeoutError'}))), false);
    assert.equal(directRetryAllowed('https://www.gap.com/', undefined, new MerchantRoutesError(['tashkent:proxy-502', 'us-vps:unreachable'], undefined)), true);
    assert.equal(directRetryAllowed('https://www.amazon.com/dp/B0C1234567', undefined, new MerchantRoutesError(['us-vps:unreachable'], undefined)), false, 'US-priced stores never go direct');
  } finally { clearInterval(keepAlive); }
  // A dead proxy and the gateway off: the server's own request still reads the store.
  const proxied = withMerchantRoutes([{name: 'tashkent', fetch: async () => { throw new Error('Importer proxy rejected the request (530).'); }}, {name: 'us-vps', fetch: async () => { throw new TypeError('fetch failed'); }}]);
  const response = await withDirectFallback(proxied, async () => new Response('page'))('https://www.gap.com/');
  assert.equal(response.headers.get('x-atlas-egress'), 'direct');
});

test('a timed-out route reads as a timeout with the route trail, and the manual form gets the name from the link', async () => {
  const source = 'https://www.target.com/p/hanes-premium-t-shirt-5pk/-/A-89003153';
  const error = await fetchProduct(source, async () => { throw new MerchantRoutesError(['us-vps:timeout', 'tashkent:timeout'], undefined); }).catch(failure => failure);
  assert.ok(error instanceof ManualEntryFallbackError);
  assert.equal(error.reason, 'timeout');
  assert.match(describeImportDiagnostic(error.diagnostic), /us-vps:timeout tashkent:timeout/);
  assert.equal(error.partial.title, 'Hanes premium t shirt 5pk');
  assert.equal(error.partial.brand, 'Target');
  assert.deepEqual(classifyImportError(error, describeImportDiagnostic(error.diagnostic)).reason, 'timeout');
  // A plain abort of the whole import ends in the same prefilled manual form.
  const ohPolly = await fetchProduct('https://us.ohpolly.com/products/piran-wide-leg-trousers', async (_input, init) => {
    throw Object.assign(new Error('aborted'), {name: init?.signal?.aborted ? 'AbortError' : 'TimeoutError'});
  }).catch(failure => failure);
  assert.ok(ohPolly instanceof ManualEntryFallbackError);
  assert.equal(ohPolly.partial.title, 'Piran wide leg trousers');
});

test('link and page partials never invent a name from ids', () => {
  assert.equal(linkPartial('https://www2.hm.com/en_us/productpage.1340783016.html').title, undefined);
  assert.equal(linkPartial('https://www.amazon.com/Sony-WH-1000XM5-Premium-Cancelling/dp/B09XS7JWHH').title, 'Sony WH 1000XM5 Premium Cancelling');
  assert.equal(linkPartial('https://www.ebay.com/itm/123456789012').title, undefined);
  const page = pagePartial('<html><head><meta property="og:title" content="Wide-Leg Trousers &amp; Belt"><meta property="og:image" content="https://cdn.example.com/a.jpg"></head></html>', 'https://www.gap.com/browse/product.do?pid=1');
  assert.equal(page.title, 'Wide-Leg Trousers & Belt');
  assert.equal(page.image, 'https://cdn.example.com/a.jpg');
  assert.equal(pagePartial('<title>Access Denied</title>', 'https://www.gap.com/x').title, undefined);
});

test('the monitor always names a reason', () => {
  assert.equal(classifyImportError(Object.assign(new Error('x'), {name: 'TimeoutError'})).reason, 'timeout');
  const parse = new ManualEntryFallbackError('page', undefined, 'parse');
  assert.match(classifyImportError(parse, 'ошибка разбора: TypeError: x').detail, /разобрать страницу.*TypeError/);
  assert.match(classifyImportError(Object.assign(new Error(''), {name: 'RangeError'})).detail, /RangeError/);
});

test('pasted text, tracking wrappers and eBay app links read as the product page', () => {
  assert.equal(linkFromText('Look what I found on eBay! https://ebay.us/m/AbC12 \nSent from my iPhone'), 'https://ebay.us/m/AbC12');
  assert.equal(linkFromText('Кроссовки (https://www.nike.com/t/a/CW2288-111).'), 'https://www.nike.com/t/a/CW2288-111');
  assert.equal(unwrapRedirectLink(new URL('https://www.google.com/url?q=https://www.zara.com/us/en/x-p01234567.html&sa=U')).href, 'https://www.zara.com/us/en/x-p01234567.html');
  assert.equal(unwrapRedirectLink(new URL('https://l.facebook.com/l.php?u=https%3A%2F%2Fwww.amazon.com%2Fdp%2FB0C1234567&h=x')).href, 'https://www.amazon.com/dp/B0C1234567');
  assert.equal(unwrapRedirectLink(new URL('https://rover.ebay.com/rover/1/711-53200-19255-0/1?mpre=https%3A%2F%2Fwww.ebay.com%2Fitm%2F123456789012&campid=1')).href, 'https://www.ebay.com/itm/123456789012');
  assert.equal(unwrapRedirectLink(new URL('https://www.google.com/url?q=http://insecure.example/')).href, 'https://www.google.com/url?q=http://insecure.example/');
  assert.equal(ebayItemLink(new URL('https://www.ebay.com/ulk/itm/123456789012?var=55&_trkparms=x')).href, 'https://www.ebay.com/itm/123456789012?var=55');
  assert.equal(ebayItemLink(new URL('https://www.ebay.com/vod/FetchOrderDetails?itemid=123456789012&transid=1')).href, 'https://www.ebay.com/itm/123456789012');
  assert.equal(ebayItemLink(new URL('https://www.ebay.co.uk/itm/Some-Title/123456789012?mkcid=16')).href, 'https://www.ebay.co.uk/itm/Some-Title/123456789012?mkcid=16', 'item pages keep their own keys');
  assert.equal(normalizeImportLink('see https://m.ebay.com/ulk/itm/123456789012').href, 'https://www.ebay.com/itm/123456789012');
  assert.throws(() => normalizeImportLink('no link here'));
});

test('a Google share link is followed through its own page to the shared store page', async () => {
  assert.equal(isShortLink(new URL('https://share.google/aBcD1234')), true);
  const hops = {
    'https://share.google/aBcD1234': 'https://www.google.com/share.google?q=aBcD1234',
    'https://www.google.com/share.google?q=aBcD1234': 'https://www.amazon.com/dp/B0C1234567?ref_=x',
  };
  const fetcher = async url => new Response(null, {status: 302, headers: hops[url] ? {location: hops[url]} : {}});
  assert.equal((await expandShortLink(new URL('https://share.google/aBcD1234'), fetcher)).href, 'https://www.amazon.com/dp/B0C1234567?ref_=x');
  // Shared Google search results stay the share link (no store page to import).
  const search = async url => new Response(null, {status: 302, headers: {location: url.startsWith('https://share.google') ? 'https://www.google.com/share.google?q=s' : 'https://www.google.com/search?q=nike'}});
  assert.equal((await expandShortLink(new URL('https://share.google/s'), search)).href, 'https://share.google/s');
});

test('Oh Polly UK reads its public Shopify product and cart JSON pinned to the UK', () => {
  const endpoints = shopifyEndpoints(new URL('https://www.ohpolly.com/products/octavya-sling-back-heels-in-chocolate-brown'));
  assert.equal(endpoints.product.href, 'https://www.ohpolly.com/products/octavya-sling-back-heels-in-chocolate-brown.js?country=GB');
  assert.equal(endpoints.currency.href, 'https://www.ohpolly.com/cart.js?country=GB');
});

test('with the dead proxy skipped, a walled gateway answer still gets the one direct request it got before', async () => {
  const memory = createRouteMemory();
  let deadCalls = 0;
  const routes = [
    {name: 'tashkent', fetch: async () => new Response('', {status: 403})},
    {name: 'us-vps', fetch: async () => { deadCalls++; throw new TypeError('fetch failed'); }},
  ];
  const direct = async () => new Response('{"ok":1}', {headers: {'content-type': 'application/json'}});
  const f = withDirectFallback(withMerchantRoutes(routes, 3000, memory), direct);
  for (const host of ['www.gap.com', 'www.zara.com', 'www.nike.com']) {
    const response = await f(`https://${host}/x`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-atlas-egress'), 'direct');
  }
  assert.equal(deadCalls, 1, 'the dead address is asked once, not on every import');
  // A US-priced store does not go direct: the import fails as a route failure, not as a store answer.
  await assert.rejects(f('https://www.amazon.com/dp/B0C1234567'), error => error.name === 'MerchantRoutesError' && /us-vps:down/.test(error.routes));
});
