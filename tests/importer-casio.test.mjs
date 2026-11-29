import test from 'node:test';
import assert from 'node:assert/strict';
import { routeHarness } from './support/route-harness.mjs';
import { allowedUrl, fetchProduct, ManualEntryFallbackError } from '../lib/importer/fetch.ts';
import { isKnownNonProductImportUrl, isMerchantProductUrl, sameMerchantRedirect } from '../lib/importer/source-identity.ts';
import { brandForHost, storefrontUrl } from '../lib/market/store-brands.ts';

const page = 'https://www.casio.com/uk/watches/casio/product.F-91WC-4A/';
const product = {
  '@type': 'Product',
  url: page,
  name: 'F-91WC-4AEF',
  color: 'Pink',
  sku: 'F-91WC-4AEF',
  image: 'https://www.casio.com/content/dam/watch.png',
};
const offer = { '@type': 'Offer', url: page, price: '32.75', priceCurrency: 'GBP', availability: 'https://schema.org/InStock' };
const recommendation = {
  '@type': 'Product',
  name: 'F-91WC-4A2EF',
  offers: { '@type': 'Offer', price: '91.50', priceCurrency: 'GBP' },
};
function sample(...nodes) {
  return new Response(`<title>F-91WC-4AEF | CASIO</title><script type="application/ld+json">${JSON.stringify(nodes)}</script>`, {
    headers: { 'Content-Type': 'text/html' },
  });
}

test('Casio UK is listed for watches; unrelated hosts and non-product routes are excluded', () => {
  assert.equal(allowedUrl(page).href, page);
  const brand = brandForHost('www.casio.com');
  assert.equal(brand.name, 'CASIO');
  assert.equal(brand.country, 'uk');
  assert.equal(storefrontUrl(brand), 'https://www.casio.com/uk/');
  assert.throws(() => allowedUrl(page.replace('www.casio.com', 'shop.casio.com')));
  assert.throws(() => allowedUrl(page.replace('www.casio.com', 'www.casio.com.example.com')));
  assert.throws(() => allowedUrl(page.replace('https:', 'http:')));
  assert.throws(() => allowedUrl(page.replace('www.casio.com', 'www.casio.com:8080')));
  assert.equal(isMerchantProductUrl(new URL(page)), true);
  assert.equal(isKnownNonProductImportUrl(new URL(page)), false);
  for (const category of ['https://www.casio.com/uk/', 'https://www.casio.com/uk/watches/', 'https://www.casio.com/uk/watches/casio/']) {
    assert.equal(isKnownNonProductImportUrl(new URL(category)), true, category);
    assert.equal(isMerchantProductUrl(new URL(category)), false, category);
  }
});

test('Casio UK redirects preserve the country and exact watch model', () => {
  assert.equal(sameMerchantRedirect(new URL(page), new URL(page.replace('www.', ''))), true);
  assert.equal(sameMerchantRedirect(new URL(page), new URL(page.replace('/uk/', '/intl/'))), false);
  assert.equal(sameMerchantRedirect(new URL(page), new URL(page.replace('4A/', '4A2/'))), false);
});

test('Casio UK imports an exact matching listing with GBP, photo and reported stock', async () => {
  const result = await fetchProduct(page, async (url) => {
    assert.equal(String(url), page);
    return sample(recommendation, {...product, offers: offer});
  });
  assert.equal(result.title, product.name);
  assert.equal(result.brand, 'CASIO');
  assert.equal(result.country, 'Великобритания');
  assert.equal(result.category, 'Аксессуары');
  assert.equal(result.image, product.image);
  assert.equal(result.price, 32.75);
  assert.equal(result.currency, 'GBP');
  assert.equal(result.shipping, undefined);
  assert.equal(result.variants?.[0]?.available, true);
  assert.equal(result.variants?.[0]?.availabilityKnown, true);
});

test('Casio UK keeps an editable partial when the matching model omits its price', async () => {
  await assert.rejects(fetchProduct(page, async () => sample(recommendation, product)), error =>
    error instanceof ManualEntryFallbackError && error.reason === 'incomplete'
      && error.partial?.title === product.name && error.partial?.price === undefined && error.partial?.currency === undefined);
});

test('Casio UK respects blocked responses and preserves explicit out-of-stock data', async () => {
  await assert.rejects(fetchProduct(page, async () => new Response('Access denied', { status: 403 })),
    error => error instanceof ManualEntryFallbackError && error.reason === 'blocked'
      && error.diagnostic?.status === 403 && error.partial?.title === 'CASIO F-91WC-4A'
      && error.partial?.price === undefined && error.partial?.image === undefined && error.partial?.variants === undefined);
  await assert.rejects(fetchProduct(page, async () => new Response('Not found', {status: 404})),
    error => !(error instanceof ManualEntryFallbackError) && /не найдена/.test(error.message));
  const result = await fetchProduct(page, async () => sample({...product, offers: {...offer, availability: 'https://schema.org/OutOfStock'}}));
  assert.equal(result.variants?.[0]?.available, false);
  assert.equal(result.variants?.[0]?.availabilityKnown, true);
});

test('the import API keeps the Casio model editable when the merchant refuses the page', async (t) => {
  const harness = routeHarness();
  const { POST } = await harness.route('app/api/import/route.ts');
  t.after(() => harness.db.sqlite.close());
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(String(url), page);
    return new Response('Access denied', { status: 403 });
  });

  const buyer = harness.signIn({ userId: 'email:casio-buyer@atlas.test', email: 'casio-buyer@atlas.test' });
  for (const cookie of [undefined, buyer]) {
    const response = await harness.call(POST, { method: 'POST', url: '/api/import', cookie, body: {url: page, fresh: true} });
    const payload = await response.json();
    assert.equal(response.status, 422);
    assert.equal(payload.manualEntryAvailable, true);
    assert.equal(payload.title, 'CASIO F-91WC-4A');
    assert.equal(payload.sourceUrl, page);
    assert.equal(payload.price, undefined);
    assert.equal(payload.variants, undefined);
    assert.notEqual(payload.errorCode, 'err_72');
  }
  await harness.settle();
});
