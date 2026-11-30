import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fetchProduct} from '../lib/importer/fetch.ts';
import {extractUniqlo, uniqloRequest} from '../lib/importer/uniqlo.ts';

// 30 November 2026: UNIQLO Japan ended in the manual form (the page is a shell); its own public commerce API prices
// every colour and size in yen. Fixtures are the real answers for E482177-000, trimmed.
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/importer/${name}`, import.meta.url), 'utf8'));
const productPayload = fixture('uniqlo-jp-price-group.json'), stockPayload = fixture('uniqlo-jp-l2s.json');
const helpers = {safeImage: value => typeof value === 'string' && value.startsWith('https://') ? value : undefined, inferCategory: () => 'Одежда', declarationFor: () => 'Брюки'};
const base = 'https://www.uniqlo.com/jp/ja/products/E482177-000/00';
const json = value => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json'}});

test('UNIQLO JP links ask the store’s own product API on the same host', () => {
  const request = uniqloRequest(new URL(base + '?colorDisplayCode=09&sizeDisplayCode=004'));
  assert.equal(request.product.href, 'https://www.uniqlo.com/jp/api/commerce/v5/ja/products/E482177-000/price-groups/00?httpFailure=true');
  assert.equal(request.stock.pathname, '/jp/api/commerce/v5/ja/products/E482177-000/price-groups/00/l2s');
  assert.equal(request.currency, 'JPY');
  assert.equal(request.color, '09');
  assert.equal(request.size, '004');
  // The US site keeps its page path; other pages are not product links.
  assert.equal(uniqloRequest(new URL('https://www.uniqlo.com/us/en/products/E482177-000/00')), undefined);
  assert.equal(uniqloRequest(new URL('https://www.uniqlo.com/jp/ja/feature/sale/women')), undefined);
});

test('UNIQLO JP: the link’s colour and size are priced in yen, with the stock of every size', () => {
  const source = base + '?colorDisplayCode=09&sizeDisplayCode=004';
  const product = extractUniqlo(productPayload, stockPayload, source, uniqloRequest(new URL(source)), helpers);
  assert.equal(product.title, '感動スリムパンツ');
  assert.equal(product.price, 4990);
  assert.equal(product.currency, 'JPY');
  assert.equal(product.country, 'Япония');
  assert.equal(product.selectedVariantColor, 'BLACK');
  assert.equal(product.selectedVariantId, '09120132');
  assert.equal(product.variants.length, 21);
  const chosen = product.variants.find(variant => variant.id === '09120132');
  assert.deepEqual([chosen.color, chosen.size, chosen.available, chosen.availabilityKnown], ['BLACK', 'M', false, true]);
  assert.ok(product.warnings.some(warning => /не в наличии/.test(warning)), 'the chosen size is sold out: said, not hidden');
  assert.match(product.image, /jpgoods_09_482177/);
  assert.equal(product.variantsComplete, true);
});

test('UNIQLO JP: a colour alone takes its price when all sizes cost the same; an unknown size or colour is never guessed', () => {
  const read = query => { const source = base + query; return extractUniqlo(productPayload, stockPayload, source, uniqloRequest(new URL(source)), helpers); };
  assert.equal(read('?colorDisplayCode=08').price, 4990);
  assert.equal(read('?colorDisplayCode=08').selectedVariantId, undefined);
  assert.equal(read('?colorDisplayCode=09&sizeDisplayCode=999').price, undefined);
  assert.equal(read('?colorDisplayCode=77&sizeDisplayCode=004').price, undefined);
  assert.equal(read('?colorDisplayCode=77').selectedVariantColor, undefined);
  // Another product's answer is not this product.
  const other = structuredClone(productPayload); other.result.productId = 'E000000-000';
  assert.equal(extractUniqlo(other, stockPayload, base, uniqloRequest(new URL(base)), helpers), undefined);
  // Without the stock answer the sizes stay, their stock unknown.
  const noStock = extractUniqlo(productPayload, undefined, base + '?colorDisplayCode=09&sizeDisplayCode=004', uniqloRequest(new URL(base + '?colorDisplayCode=09&sizeDisplayCode=004')), helpers);
  assert.equal(noStock.price, 4990);
  assert.equal(noStock.variants.every(variant => variant.availabilityKnown === false), true);
});

test('UNIQLO JP import uses only the API answers; when the API refuses, the page is read as before', async () => {
  const source = base + '?colorDisplayCode=09&sizeDisplayCode=004';
  const seen = [];
  const product = await fetchProduct(source, async input => {
    const url = new URL(String(input)); seen.push(url.pathname);
    return json(url.pathname.endsWith('/l2s') ? stockPayload : productPayload);
  });
  assert.equal(product.price, 4990);
  assert.equal(product.method, 'UNIQLO public product data');
  assert.deepEqual(seen.sort(), ['/jp/api/commerce/v5/ja/products/E482177-000/price-groups/00', '/jp/api/commerce/v5/ja/products/E482177-000/price-groups/00/l2s']);
  const fallback = [];
  await assert.rejects(fetchProduct(source, async input => {
    const url = new URL(String(input)); fallback.push(url.pathname);
    return url.pathname.includes('/api/') ? json({status: 'nok', error: {code: 25}}) : new Response('<html><title>UNIQLO</title></html>', {headers: {'content-type': 'text/html'}});
  }));
  assert.ok(fallback.includes('/jp/ja/products/E482177-000/00'), 'the page itself is the second path');
});
