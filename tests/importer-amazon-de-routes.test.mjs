import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {routeHarness} from './support/route-harness.mjs';
import {createImporterProxyServer} from '../deploy/upcloud/importer-proxy-server.mjs';

// 8.12.2026: amazon.de ended in the manual form on production. The gateway refused the session's cookies and the
// address change (400), and Amazon's EU storefronts answered the Tashkent address with the "continue shopping" page.
// Now the VPS reads amazon.de first and the gateway (the real proxy server here, its store stubbed) carries the whole
// Berlin session when the VPS meets that page. Each request goes to exactly one route; nothing leaves outside the ladder.
const page = name => readFileSync(new URL(`./fixtures/importer/${name}`, import.meta.url), 'utf8');
const uzbekistan = page('amazon-de-uzbekistan.html'), berlin = page('amazon-de-berlin.html');
const link = 'https://www.amazon.de/-/en/X50-Ultra-avoidance-navigation-anti-tangle/dp/B0DPB7RN2L/?_encoding=UTF8&th=1';
// Amazon's own markup, trimmed: amazon.de's form posts to /errors_page/ (amazon.com's to /errors/).
const wall = '<html><head><title dir="ltr">Amazon.de</title></head><body><h4>Click the button below to continue shopping</h4>'
  + '<form method="get" action="/errors_page/validateCaptcha" name=""><input type=hidden name="amzn" value="x"><button type="submit">Continue shopping</button></form></body></html>';
const gateway = 'https://gateway.example.com/v1/fetch';
const oldUsProxy = 'https://us-proxy.example.com/v1/fetch';
const secret = 'a1'.repeat(32);

/** amazon.de itself: the page, the Berlin address change, then the priced page. */
function amazon(route, log, {walled = false} = {}) {
  let located = false;
  return async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    log.push({route, method, path: url.pathname + url.search, cookie: new Headers(init.headers).get('cookie') ?? ''});
    if (walled) return new Response(wall, {headers: {'content-type': 'text/html'}});
    const cookies = {'set-cookie': 'session-id=262-1; Path=/'};
    if (method === 'POST') { located = true; return Response.json({isValidAddress: 1, address: {countryCode: 'DE', zipCode: '10115'}}, {headers: cookies}); }
    return new Response(located ? berlin : uzbekistan, {headers: {...cookies, 'content-type': 'text/html'}});
  };
}

test('amazon.de on production: the VPS first, the gateway carries the whole Berlin session when the VPS is walled', async t => {
  const harness = routeHarness({
    ATLAS_TASHKENT_PROXY_URL: gateway, ATLAS_TASHKENT_PROXY_SECRET: secret,
    ATLAS_IMPORT_PROXY_URL: oldUsProxy, ATLAS_IMPORT_PROXY_SECRET: secret,
    ATLAS_AMAZON_US_VPS_DIRECT: '1',
  });
  const {merchantRequest} = await harness.route('lib/importer/worker-fetch.ts');
  const {fetchProduct, resetAmazonSession} = await harness.route('lib/importer/fetch.ts');
  const log = [];
  let store = amazon('gateway', log);
  const server = createImporterProxyServer({secret, allowedHosts: new Set(['www.amazon.de']), fetcher: (...args) => store(...args)});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { harness.db.sqlite.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const local = `http://127.0.0.1:${server.address().port}/v1/fetch`;
  const realFetch = globalThis.fetch;
  let vps;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = String(input instanceof URL ? input.href : input);
    if (url === gateway) return realFetch(local, init);
    if (url === oldUsProxy) { log.push({route: 'old-us-proxy'}); throw new TypeError('fetch failed'); }
    return vps(input, init);
  });
  const glow = '/portal-migration/hz/glow/address-change?actionSource=glow';
  const product = '/-/en/X50-Ultra-avoidance-navigation-anti-tangle/dp/B0DPB7RN2L/?_encoding=UTF8&th=1';

  // The VPS reads the page: all three requests leave from it, the gateway and the old US proxy are not asked.
  resetAmazonSession();
  vps = amazon('vps', log);
  const fromVps = await fetchProduct(link, merchantRequest);
  assert.equal(fromVps.price, 569);
  assert.equal(fromVps.currency, 'EUR');
  assert.deepEqual(log.map(entry => `${entry.route} ${entry.method} ${entry.path}`), [`vps GET ${product}`, `vps POST ${glow}`, `vps GET ${product}`]);
  assert.ok(log.every(entry => /i18n-prefs=EUR/.test(entry.cookie)));

  // Amazon answers the VPS with its "continue shopping" page: the gateway reads the page, changes the address and reads
  // the priced page; the VPS, which refused, is not asked again in between.
  resetAmazonSession();
  log.length = 0;
  vps = amazon('vps', log, {walled: true});
  store = amazon('gateway', log);
  const fromGateway = await fetchProduct(link, merchantRequest);
  assert.equal(fromGateway.price, 569);
  assert.equal(fromGateway.currency, 'EUR');
  assert.deepEqual(log.map(entry => `${entry.route} ${entry.method} ${entry.path}`), [`vps GET ${product}`, `gateway GET ${product}`, `gateway POST ${glow}`, `gateway GET ${product}`]);
  assert.match(log[2].cookie, /session-id=262-1/);
  resetAmazonSession();
});
