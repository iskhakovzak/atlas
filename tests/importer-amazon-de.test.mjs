import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extractProduct} from '../lib/importer/extract.ts';
import {fetchProduct, linkPartial, ManualEntryFallbackError, resetAmazonSession} from '../lib/importer/fetch.ts';
import {blockedSignal} from '../deploy/upcloud/merchant-engines.mjs';

// 30 November 2026: amazon.de ended in the manual form. With a delivery address in Uzbekistan Amazon hides the buy
// box ("cannot be dispatched to your selected delivery location"); a Berlin postcode shows the price. Fixtures are the
// real pages, trimmed to what the importer reads.
const page = name => readFileSync(new URL(`./fixtures/importer/${name}`, import.meta.url), 'utf8');
const uzbekistan = page('amazon-de-uzbekistan.html'), berlin = page('amazon-de-berlin.html');
const link = 'https://www.amazon.de/-/en/X50-Ultra-avoidance-navigation-anti-tangle/dp/B0DPB7RN2L/?_encoding=UTF8&th=1';
const html = (body, status = 200) => new Response(body, {status, headers: {'content-type': 'text/html', 'x-atlas-route': 'tashkent'}});

test('amazon.de: the Berlin page is priced in euros from Germany; the Uzbekistan page says why there is no price', () => {
  const located = extractProduct(berlin, link);
  assert.equal(located.title, 'Dreame X50 Ultra Complete Robot Vacuum Cleaner and Mop, 20,000 Pa');
  assert.equal(located.price, 569);
  assert.equal(located.currency, 'EUR');
  assert.equal(located.country, 'Германия');
  assert.match(located.image, /^https:\/\/m\.media-amazon\.com\//);
  const hidden = extractProduct(uzbekistan, link);
  assert.equal(hidden.price, undefined);
  assert.ok(hidden.warnings.some(warning => /адрес доставки/.test(warning)));
  // The German page writes "569,00 €" and "1.449,99 €".
  assert.equal(extractProduct(berlin.replace('€569.00', '569,00 €'), link).price, 569);
  assert.equal(extractProduct(berlin.replace('€569.00', '1.449,99 €'), link).price, 1449.99);
});

test('amazon.de import sets a Berlin delivery address the way amazon.com sets its ZIP, then reads the price', async () => {
  resetAmazonSession();
  const calls = [];
  const product = await fetchProduct(link, async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push(`${init.method ?? 'GET'} ${url.pathname}`);
    if (init.method === 'POST') {
      assert.equal(new Headers(init.headers).get('anti-csrftoken-a2z'), 'TEST-TOKEN');
      assert.equal(new URLSearchParams(String(init.body)).get('zipCode'), '10115');
      return Response.json({isValidAddress: 1, address: {countryCode: 'DE', zipCode: '10115'}}, {headers: {'x-atlas-route': 'tashkent', 'set-cookie': 'session-id=1'}});
    }
    return html(calls.length === 1 ? uzbekistan : berlin);
  });
  assert.deepEqual(calls, ['GET /-/en/X50-Ultra-avoidance-navigation-anti-tangle/dp/B0DPB7RN2L/', 'POST /portal-migration/hz/glow/address-change', 'GET /-/en/X50-Ultra-avoidance-navigation-anti-tangle/dp/B0DPB7RN2L/']);
  assert.equal(product.price, 569);
  assert.equal(product.currency, 'EUR');
  assert.equal(product.country, 'Германия');
  resetAmazonSession();
});

test('amazon.de: Amazon’s "continue shopping" page is a wall, never pressed; the manual form keeps the link’s name', async () => {
  resetAmazonSession();
  const wall = '<html><head><title dir="ltr">Amazon.de</title></head><body><h4>Click the button below to continue shopping</h4>'
    + '<form method="get" action="/errors/validateCaptcha" name=""><input type=hidden name="amzn" value="x"><button type="submit">Continue shopping</button></form></body></html>';
  assert.equal(blockedSignal(200, undefined, 'text/html', Buffer.from(wall)), 'amazon-interstitial');
  const methods = [];
  await assert.rejects(fetchProduct(link, async (input, init = {}) => { methods.push(`${init.method ?? 'GET'} ${new URL(String(input)).pathname}`); return html(wall); }),
    error => error instanceof ManualEntryFallbackError && error.reason === 'blocked' && error.partial?.brand === 'Amazon' && /X50 Ultra/.test(error.partial?.title ?? ''));
  assert.ok(methods.every(entry => !entry.includes('validateCaptcha')), 'the wall’s form is never submitted');
  assert.equal(linkPartial(link).brand, 'Amazon');
  assert.equal(linkPartial('https://www.amazon.com/dp/B0DPB7RN2L').brand, 'Amazon US');
});

// 8.12.2026: on production the Berlin page came without a price. A price in another currency (Amazon's converter for a
// visitor abroad) is not a euro price; the importer names the euro itself (i18n-prefs=EUR) on every request.
test('amazon.de: a price in another currency than the euro is not read as euros', () => {
  for (const shown of ['USD 612.34', '$612.34', 'US$612.34', '612,34 USD']) {
    const product = extractProduct(berlin.replace('€569.00', shown), link);
    assert.equal(product.price, undefined, shown);
    assert.equal(product.currency, undefined, shown);
    assert.ok(product.warnings.some(warning => /цену в USD/.test(warning)), shown);
  }
  assert.equal(extractProduct(berlin.replace('€569.00', 'EUR 569.00'), link).price, 569);
  assert.equal(extractProduct(berlin.replace('€569.00', '569,00 EUR'), link).currency, 'EUR');
});

test('amazon.de names the euro on every request, also when Amazon set another currency and for the kept session', async () => {
  resetAmazonSession();
  const cookies = [];
  const answer = async (input, init = {}) => {
    cookies.push(new Headers(init.headers).get('cookie') ?? '');
    const headers = {'x-atlas-route': 'us-vps', 'set-cookie': 'i18n-prefs=USD; Path=/'};
    if (init.method === 'POST') return Response.json({isValidAddress: 1, address: {countryCode: 'DE', zipCode: '10115'}}, {headers});
    return new Response(cookies.length === 1 ? uzbekistan : berlin, {headers: {...headers, 'content-type': 'text/html'}});
  };
  assert.equal((await fetchProduct(link, answer)).price, 569);
  // The next item within 15 minutes: one request on the kept session.
  assert.equal((await fetchProduct(link, answer)).currency, 'EUR');
  assert.equal(cookies.length, 4);
  for (const cookie of cookies) assert.match(cookie, /(?:^|; )i18n-prefs=EUR(?:;|$)/);
  resetAmazonSession();
});
