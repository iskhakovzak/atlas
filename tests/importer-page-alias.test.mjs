import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProduct } from '../lib/importer/extract.ts';

// 10.12.2026: Apple's buy pages describe the product at the carrier option's address and declare that address
// canonical, while customers paste the page's own link (or an /xc/product/ short link that lands there). Three imports
// of an iPhone 18 Pro Max fell to the manual form on 13.11.2026.
const page = (canonical, productUrl, extra = '') => `<!doctype html><html><head>
<title>Buy iPhone 18 Pro Max 256GB Silver - Apple</title>
<link rel="canonical" href="${canonical}" />
<meta property="og:url" content="${canonical}" />
<meta property="og:title" content="Buy iPhone 18 Pro Max 256GB Silver" />
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'Product', name: 'iPhone 18 Pro Max 256GB Silver',
  url: productUrl, mainEntityOfPage: productUrl, color: 'Silver', image: 'https://store.storeimages.cdn-apple.com/iphone.jpg',
  offers: ['unlocked', 'verizon', 'att', 'tmobile'].map(carrier => ({ '@type': 'Offer', priceCurrency: 'USD', price: 1299, sku: `MJW54LL/A+${carrier}` })),
})}</script>${extra}</head><body></body></html>`;

const link = 'https://www.apple.com/shop/buy-iphone/iphone-18-pro/6.9-inch-display-256gb-silver';
const unlocked = link + '-unlocked';

test('a product named at the page’s own canonical address is the linked product', () => {
  const product = extractProduct(page(unlocked, unlocked), link);
  assert.equal(product.price, 1299);
  assert.equal(product.currency, 'USD');
  assert.equal(product.method, 'JSON-LD');
});

test('the canonical address never brings in another host’s product or overrides a product named at the link', () => {
  const elsewhere = 'https://www.example-reseller.com/iphone-18-pro-max';
  assert.equal(extractProduct(page(elsewhere, elsewhere), link).price, undefined, 'a canonical on another host is ignored');
  const recommendation = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'AirTag', url: 'https://www.apple.com/shop/buy-airtag/airtag', offers: { '@type': 'Offer', price: 29, priceCurrency: 'USD' } })}</script>`;
  // The linked product is named at the link: the canonical alias is not used and the recommendation stays out.
  const own = extractProduct(page(unlocked, link, recommendation), link);
  assert.equal(own.price, 1299);
  assert.equal(own.title.replace(/[\s ]+/g, ' '), 'iPhone 18 Pro Max 256GB Silver', 'Apple writes no-break spaces in the name');
});
