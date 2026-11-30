import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extractProduct} from '../lib/importer/extract.ts';
import {importerEngineHints, isBrowserStoreHost} from '../lib/importer/stores.ts';

const ld = value => '<script type="application/ld+json">' + JSON.stringify(value) + '</script>';

test('Pull&Bear: the page’s only product at the bare article address is the linked colour (?cS=)', () => {
  const html = ld({'@context': 'http://schema.org/', '@type': 'Product', name: 'Pink barrel jeans', image: 'https://static.pullandbear.net/a/07670309620-M.jpg', sku: '07670309-I2026',
    offers: {'@type': 'Offer', priceCurrency: 'USD', price: '59.9', url: 'https://www.pullandbear.com/us/pink-barrel-jeans-l07670309', availability: 'http://schema.org/InStock'}});
  const result = extractProduct(html, 'https://www.pullandbear.com/us/pink-barrel-jeans-l07670309?cS=620&pelement=748857073');
  assert.equal(result.price, 59.9);
  assert.equal(result.currency, 'USD');
  // A recommendation next to it is a second product: then the bare address no longer identifies the link.
  const two = html + ld({'@type': 'Product', name: 'Other jeans', offers: {'@type': 'Offer', priceCurrency: 'USD', price: '19.9', url: 'https://www.pullandbear.com/us/other-l1'}});
  assert.equal(extractProduct(two, 'https://www.pullandbear.com/us/pink-barrel-jeans-l07670309?cS=620').price, undefined);
});

test('Lululemon: a link with ?color= is priced from that colour’s sizes; without a colour no price is guessed', () => {
  const base = 'https://shop.lululemon.com/p/align-pant-2/i4goprzy85';
  const child = (color, colorName, size, price) => ({'@type': 'Product', name: `Align Pant - ${colorName} - ${size}`, url: `${base}?sz=${size}&color=${color}`, sku: color + size, color: colorName, size: [size],
    image: 'https://images.lululemon.com/is/image/lululemon/LW5DRJS_1',
    offers: [{'@type': 'Offer', priceCurrency: 'USD', price, url: `${base}?sz=${size}&color=${color}`, availability: 'https://schema.org/InStock'}]});
  const html = ld({'@context': 'https://schema.org', '@type': 'ProductGroup', name: 'lululemon Align High-Rise Pant 25"', url: base, brand: {'@type': 'Brand', name: 'lululemon'},
    hasVariant: [child('62220', 'Raspberry coulis', '4', '49'), child('62220', 'Raspberry coulis', '6', '49'), child('0001', 'Black', '4', '98'), child('0001', 'Black', '6', '98')]});
  assert.equal(extractProduct(html, base + '?color=62220').price, 49);
  assert.equal(extractProduct(html, base + '?color=0001').price, 98);
  assert.equal(extractProduct(html, base + '?color=0001&sz=6').price, 98);
  assert.equal(extractProduct(html, base).price, undefined, 'colours differ in price: the customer picks one');
  assert.equal(extractProduct(html, base + '?color=9999').price, undefined, 'an unknown colour never borrows another one’s price');
});

test('Lululemon: a link opened from a listing (&fp=1) still finds its colour and size in the real page', () => {
  const html = readFileSync(new URL('./fixtures/importer/lululemon-ear-warmer.html', import.meta.url), 'utf8');
  const base = 'https://shop.lululemon.com/p/fleece-lined-running-ear-warmer/azu1b9oqsh';
  for (const link of [base + '?color=0001&fp=1&sz=S', base + '?color=0001&fp=1', base + '?color=0001&sz=S']) {
    const result = extractProduct(html, link);
    assert.equal(result.price, 38, link);
    assert.equal(result.currency, 'USD', link);
  }
  assert.equal(extractProduct(html, base + '?color=0001&fp=1&sz=S').sku, '159401263', 'the size from the link');
});

test('stores the monitor showed walled from the server now start on the gateway’s Chrome', () => {
  for (const host of ['www.chanel.com', 'shop.lululemon.com', 'www.pullandbear.com', 'www.sephora.com']) assert.equal(isBrowserStoreHost(host), true, host);
  const hints = importerEngineHints();
  assert.equal(hints['shop.lululemon.com'], 'browser');
  assert.equal(hints['shop.mango.com'], 'impersonate');
});
