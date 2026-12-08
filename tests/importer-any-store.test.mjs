import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anyStoreUrl, fetchAnyStoreProduct, guardedLookup, isPublicAddress, readAnyStorePage, unverifiedStoreWarning, AnyStoreBlockedAddressError,
} from '../lib/importer/any-store.ts';
import { digestMessage } from '../lib/market/import-monitor.ts';

// "Any store" (8.12.2026): a page outside the allowlist, read once from the VPS for the hand-filled form only.

test('only globally routable addresses pass: private, loopback, link-local, CGNAT, metadata, ULA and tunnels are refused', () => {
  for (const address of ['8.8.8.8', '93.184.215.14', '151.101.1.69', '2a00:1450:4001:82f::200e', '2606:4700::6810:84e5', '2001:4860:4860::8888'])
    assert.equal(isPublicAddress(address), true, address);
  for (const address of [
    '127.0.0.1', '127.255.255.254', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '100.127.255.254',
    '169.254.169.254', '169.254.0.1', '0.0.0.0', '0.1.2.3', '192.0.0.170', '192.0.2.10', '198.18.0.1', '198.51.100.7', '203.0.113.9',
    '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255', '192.88.99.1',
    '::', '::1', 'fe80::1', 'fe80::1%eth0', 'fc00::1', 'fd00:ec2::254', 'fd12:3456:789a::1', 'fec0::1', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '64:ff9b::10.0.0.1', '64:ff9b::a00:1',
    '2001:db8::1', '2001::1', '2002:7f00:1::1', '3fff::1', '100::1',
    '2130706433', '0177.0.0.1', '0x7f.0.0.1', '127.1', '', 'not-an-ip', '1.2.3', '1.2.3.4.5', '256.1.1.1', '01.2.3.4',
  ]) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('::ffff:8.8.8.8'), true, 'a mapped public IPv4 address is that address');
});

test('the link: https only (http upgraded on the default port), no credentials, no port, no IP literal in any spelling', () => {
  assert.equal(anyStoreUrl('https://shop.example.de/p/1').href, 'https://shop.example.de/p/1');
  assert.equal(anyStoreUrl('http://shop.example.de/p/1').href, 'https://shop.example.de/p/1');
  assert.equal(anyStoreUrl('http://shop.example.de:80/p/1').href, 'https://shop.example.de/p/1');
  assert.equal(anyStoreUrl('https://shop.example.de:443/p/1').href, 'https://shop.example.de/p/1');
  for (const value of [
    'http://shop.example.de:8080/p', 'https://shop.example.de:8443/p', 'https://user:pass@shop.example.de/p', 'https://user@shop.example.de/p',
    'https://127.0.0.1/p', 'https://2130706433/p', 'https://0177.0.0.1/p', 'https://0x7f.0.0.1/p', 'https://0x7f000001/p', 'https://127.1/p',
    'https://[::1]/p', 'https://[fd00::1]/p', 'https://[::ffff:127.0.0.1]/p', 'https://localhost/p', 'https://printer.local/p', 'https://db.internal/p',
    'ftp://shop.example.de/p', 'file:///etc/passwd', 'gopher://shop.example.de/', 'https://shop/p', 'https://shop.example.123/p',
  ]) assert.throws(() => anyStoreUrl(value), value);
});

test('the connection lookup refuses a name with any private address, and keeps the checked address for the socket', async () => {
  const table = {
    'shop.example.de': [{address: '93.184.215.14', family: 4}],
    'mixed.example.de': [{address: '93.184.215.14', family: 4}, {address: '10.0.0.7', family: 4}],
    'rebind.example.de': [{address: '127.0.0.1', family: 4}],
    'ula.example.de': [{address: 'fd00::5', family: 6}],
    'metadata.example.de': [{address: '169.254.169.254', family: 4}],
    'nip.example.de': [{address: '::ffff:192.168.0.1', family: 6}],
  };
  const dns = (name, options, callback) => table[name] ? callback(null, table[name]) : callback(Object.assign(new Error('ENOTFOUND'), {code: 'ENOTFOUND'}), []);
  const lookup = guardedLookup(dns);
  const ask = (name, options = {}) => new Promise(resolve => lookup(name, options, (error, address, family) => resolve({error, address, family})));
  assert.deepEqual(await ask('shop.example.de'), {error: null, address: '93.184.215.14', family: 4});
  assert.deepEqual((await ask('shop.example.de', {all: true})).address, [{address: '93.184.215.14', family: 4}]);
  for (const name of ['mixed.example.de', 'rebind.example.de', 'ula.example.de', 'metadata.example.de', 'nip.example.de'])
    assert.ok((await ask(name)).error instanceof AnyStoreBlockedAddressError, name);
  assert.equal((await ask('missing.example.de')).error.code, 'ENOTFOUND');
});

/** A transport that answers by URL and checks each hop's name with the guarded lookup, as the Node transport does. */
function fakeStore(routes, dnsTable = {}) {
  const lookup = guardedLookup((name, options, callback) => callback(null, dnsTable[name] ?? [{address: '93.184.215.14', family: 4}]));
  const seen = [];
  const transport = async (url, format) => {
    seen.push(url.href);
    await new Promise((resolve, reject) => lookup(url.hostname, {}, error => error ? reject(error) : resolve()));
    const answer = routes[url.href];
    if (!answer) return {status: 404};
    return typeof answer === 'function' ? answer(format) : answer;
  };
  return {transport, seen};
}
const html = body => ({status: 200, contentType: 'text/html; charset=utf-8', body});
const signal = () => AbortSignal.timeout(5_000);

test('redirects are followed by hand and every hop is checked again: private targets, DNS rebinding, http, ports, credentials', async () => {
  const product = html('<html><title>ok</title></html>');
  // DNS rebinding through a hop: the second name resolves to the loopback address.
  const rebind = fakeStore({'https://shop.example.de/p': {status: 302, location: 'https://cdn.example.de/p'}, 'https://cdn.example.de/p': product},
    {'cdn.example.de': [{address: '127.0.0.1', family: 4}]});
  await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/p'), rebind.transport, signal()), {name: 'AnyStoreReadError', reason: 'address'});
  for (const location of ['https://127.0.0.1/p', 'https://[::1]/p', 'https://169.254.169.254/latest/meta-data/', 'https://2130706433/', 'http://shop.example.de/p',
    'https://shop.example.de:8443/p', 'https://admin:x@shop.example.de/p', 'file:///etc/passwd', 'https://localhost/p']) {
    const store = fakeStore({'https://shop.example.de/p': {status: 301, location}});
    await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/p'), store.transport, signal()), {reason: 'redirect'}, location);
    assert.deepEqual(store.seen, ['https://shop.example.de/p'], `${location}: never requested`);
  }
  // A redirect to a name that resolves privately: refused when connecting.
  const metadata = fakeStore({'https://shop.example.de/p': {status: 302, location: 'https://meta.example.de/'}}, {'meta.example.de': [{address: '169.254.169.254', family: 4}]});
  await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/p'), metadata.transport, signal()), {reason: 'address'});
  // A public redirect chain is followed, but never more than four hops.
  const ok = fakeStore({'https://shop.example.de/p': {status: 301, location: '/de/p'}, 'https://shop.example.de/de/p': product});
  assert.equal((await readAnyStorePage(new URL('https://shop.example.de/p'), ok.transport, signal())).url.href, 'https://shop.example.de/de/p');
  const loop = fakeStore(Object.fromEntries([0, 1, 2, 3, 4, 5].map(i => [`https://shop.example.de/${i}`, {status: 302, location: `/${i + 1}`}])));
  await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/0'), loop.transport, signal()), {reason: 'redirect'});
  assert.equal(loop.seen.length, 5);
  // The starting link itself goes through the same checks.
  await assert.rejects(async () => readAnyStorePage(new URL('https://10.0.0.1/p'), ok.transport, signal()));
});

test('walls, errors and non-HTML answers end the read; a size cap from the transport is a response failure', async () => {
  const blocked = fakeStore({'https://shop.example.de/p': {status: 403}});
  await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/p'), blocked.transport, signal()), {reason: 'blocked'});
  const pdf = fakeStore({'https://shop.example.de/p': {status: 200, contentType: 'application/pdf', body: '%PDF'}});
  await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/p'), pdf.transport, signal()), {reason: 'response'});
  const huge = {transport: async () => { throw Object.assign(new Error('response_limit'), {code: 'ERESPONSELIMIT'}); }};
  await assert.rejects(readAnyStorePage(new URL('https://shop.example.de/p'), huge.transport, signal()), {reason: 'response'});
});

const ld = (data) => `<html><head><title>T</title><meta property="og:site_name" content="Example"></head><body><script type="application/ld+json">${JSON.stringify(data)}</script></body></html>`;

test('a JSON-LD product page prefills the form, marked unverified; currency and country come from the page and the address', async () => {
  const url = 'https://www.example-mode.de/de-DE/jacke-123456.html?utm_source=x';
  const store = fakeStore({[url]: html(ld({'@context': 'https://schema.org', '@type': 'Product', name: 'Daunenjacke', brand: {'@type': 'Brand', name: 'Example'},
    image: ['https://cdn.example-mode.de/a.jpg'], offers: {'@type': 'Offer', price: '149.95', priceCurrency: 'EUR', availability: 'https://schema.org/InStock'}}))});
  const result = await fetchAnyStoreProduct(url, store.transport);
  assert.equal(result.complete, true);
  assert.equal(result.partial.title, 'Daunenjacke');
  assert.equal(result.partial.price, 149.95);
  assert.equal(result.partial.currency, 'EUR');
  assert.equal(result.partial.country, 'Германия');
  assert.equal(result.partial.warnings[0], unverifiedStoreWarning);
  assert.match(result.partial.method, /магазин не проверен Atlas/);
});

test('microdata and Open Graph prices count; a price without a currency gets the storefront currency only as a flagged guess', async () => {
  const og = 'https://shop.example.co.uk/item/77';
  const ogStore = fakeStore({[og]: html('<html><head><meta property="og:title" content="Wool scarf"><meta property="product:price:amount" content="35.00"><meta property="product:price:currency" content="GBP"><meta property="og:type" content="product"></head></html>')});
  const fromOg = await fetchAnyStoreProduct(og, ogStore.transport);
  assert.equal(fromOg.partial.price, 35);
  assert.equal(fromOg.partial.currency, 'GBP');
  assert.equal(fromOg.partial.country, 'Великобритания');
  const noCurrency = 'https://shop.example.pl/p/9';
  const plStore = fakeStore({[noCurrency]: html('<html><head><meta property="og:title" content="Kurtka"><meta property="product:price:amount" content="299"></head></html>')});
  const guessed = await fetchAnyStoreProduct(noCurrency, plStore.transport);
  assert.equal(guessed.partial.currency, 'PLN', 'offered from the .pl domain');
  assert.equal(guessed.complete, false, 'a guessed currency never makes the read complete');
  assert.ok(guessed.partial.warnings.some(item => /не указал валюту/.test(item)));
});

test('a Shopify store outside the list: the public /products/<handle>.js gives the options in the page currency', async () => {
  const url = 'https://brand.example.com/products/linen-shirt';
  const page = '<html><head><meta property="og:title" content="Linen shirt"><script>var Shopify = Shopify || {}; Shopify.shop = "brand.myshopify.com"; Shopify.currency = {"active":"EUR","rate":"1.0"};</script></head><body>cdn.shopify.com</body></html>';
  const json = {id: 1, title: 'Linen shirt', handle: 'linen-shirt', vendor: 'Brand', images: ['//brand.example.com/cdn/shop/a.jpg'], options: [{name: 'Size', values: ['S', 'M']}],
    variants: [{id: 11, title: 'S', option1: 'S', price: 5900, available: true}, {id: 12, title: 'M', option1: 'M', price: 5900, available: false}]};
  const store = fakeStore({[url]: html(page), 'https://brand.example.com/products/linen-shirt.js': {status: 200, contentType: 'application/javascript', body: JSON.stringify(json)}});
  const result = await fetchAnyStoreProduct(url, store.transport);
  assert.ok(store.seen.includes('https://brand.example.com/products/linen-shirt.js'));
  assert.equal(result.partial.currency, 'EUR');
  assert.equal(result.partial.variants?.length, 2);
  assert.equal(result.complete, true);
});

test('a wall or a timeout gives the link’s own prefill, never an error, and a reason for the monitor', async () => {
  const url = 'https://www.example-shop.fr/produit/veste-en-laine-123';
  const wall = fakeStore({[url]: html('<html><head><title>Just a moment...</title></head><body>cf-chl</body></html>')});
  const walled = await fetchAnyStoreProduct(url, wall.transport);
  assert.equal(walled.complete, false);
  assert.equal(walled.reason, 'blocked');
  assert.match(walled.partial.title ?? '', /veste en laine/i);
  const slow = await fetchAnyStoreProduct(url, async (target, format, signal) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('t'), {name: 'TimeoutError'})))), {timeoutMs: 50});
  assert.equal(slow.reason, 'timeout');
  const rebound = await fetchAnyStoreProduct(url, async () => { throw new AnyStoreBlockedAddressError(); });
  assert.equal(rebound.reason, 'address');
});

test('the monitor names unverified reads only in the daily summary', () => {
  const message = digestMessage('2026-12-08', [{host: 'www.example-shop.fr', kind: 'unverified', count: 3}, {host: 'shop.example.de', kind: 'unverified', count: 1}], [], Date.now());
  assert.match(message, /Прочитаны без проверки Atlas \(цену подтверждает оператор\): 4/);
});
