import test from 'node:test';
import assert from 'node:assert/strict';
import {createEnginePlanner, fetchWithEngines} from '../deploy/upcloud/merchant-engines.mjs';
import {loadBrowserEngine} from '../deploy/upcloud/browser-engine.mjs';
import {extractProduct} from '../lib/importer/extract.ts';
import {fetchProduct} from '../lib/importer/fetch.ts';
import {newBalanceModelUrl} from '../lib/importer/newbalance.ts';

const page = (body, status = 200) => new Response(body, {status, headers: {'content-type': 'text/html; charset=utf-8'}});
const productHtml = '<html><script type="application/ld+json">{"@type":"Product","name":"Cologne","offers":{"price":"20","priceCurrency":"USD"}}</script></html>';
const ld = value => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

test('auto mode reaches the desktop browser only after the cheaper engines meet a wall, then starts with it', async () => {
  const deadlines = [];
  const engines = {
    fetch: async () => page('<title>Access Denied</title>', 403),
    impersonate: async () => page('<title>Access Denied</title>', 403),
    browser: async (_target, options) => { deadlines.push(options.deadline); return page(productHtml); },
  };
  const planner = createEnginePlanner(['fetch', 'impersonate', 'browser']);
  const target = new URL('https://www.sephora.com/product/x-P1');
  const first = await fetchWithEngines({target, method: 'GET', headers: {}, mode: 'auto', engines, planner});
  assert.equal(first.engine, 'browser');
  assert.deepEqual(first.attempts, ['fetch:403:http-403', 'impersonate:403:http-403', 'browser:200']);
  assert.ok(Number.isFinite(deadlines[0]) && deadlines[0] > Date.now(), 'the browser learns its own deadline');
  const second = await fetchWithEngines({target, method: 'GET', headers: {}, mode: 'auto', engines, planner});
  assert.deepEqual(second.attempts, ['browser:200']);
  // A session request (Amazon's cookies) never escalates to another engine.
  const session = await fetchWithEngines({target, method: 'GET', headers: {cookie: 'a=b'}, mode: 'auto', engines, planner});
  assert.deepEqual(session.attempts, ['fetch:403:http-403']);
});

test('the browser engine is off without an installed Chrome', () => {
  assert.equal(loadBrowserEngine({executable: undefined}), undefined);
  assert.equal(loadBrowserEngine({executable: 'C:/no/such/chrome.exe', profileDir: 'x'}), undefined);
});

test('Sephora: the linked SKU from the page state, every size with sale and list prices', () => {
  const source = 'https://www.sephora.com/product/raspberry-ripple-cologne-P517158?skuId=2890044&icid2=homepage';
  const sku = (skuId, size, list, sale, extra = {}) => ({skuId, size, variationValue: `${size} cologne spray`, listPrice: list, salePrice: sale, isOutOfStock: false, skuImages: {imageUrl: `https://www.sephora.com/productimages/sku/s${skuId}-main-zoom.jpg`}, ...extra});
  const state = {page: {product: {
    productId: 'P517158', variationType: 'Size + Concentration + Formulation',
    productDetails: {displayName: 'Raspberry Ripple Cologne with White Musk', brand: {displayName: 'Jo Malone London'}},
    parentCategory: {displayName: 'Perfume'},
    currentSku: sku('2890044', '3.4 oz/100 ml', '$175.00', '$122.50'),
    onSaleChildSkus: [sku('2890028', '0.34 oz/10 mL', '$38.00', '$26.60'), sku('2890044', '3.4 oz/100 ml', '$175.00', '$122.50'), sku('2890069', '1 oz/30 ml', '$95.00', '$66.50', {isOutOfStock: true})],
  }}};
  const html = `<script id="linkStore" type="text/json">${JSON.stringify(state)}</script>`;
  const result = extractProduct(html, source);
  assert.equal(result.title, 'Raspberry Ripple Cologne with White Musk');
  assert.equal(result.brand, 'Jo Malone London');
  assert.equal(result.price, 122.5);
  assert.equal(result.referencePrice, 175);
  assert.equal(result.currency, 'USD');
  assert.equal(result.selectedVariantId, '2890044');
  assert.deepEqual(result.variants.map(v => [v.size, v.price, v.compareAtPrice, v.available]), [
    ['3.4 oz/100 ml', 122.5, 175, true], ['0.34 oz/10 mL', 26.6, 38, true], ['1 oz/30 ml', 66.5, 95, false],
  ]);
  assert.equal(extractProduct(html, source.replace('2890044', '2890028')).price, 26.6);
  // A SKU that is not on the page, or another product's page, gives no price.
  assert.equal(extractProduct(html, source.replace('2890044', '9999999')).price, undefined);
  assert.equal(extractProduct(html, 'https://www.sephora.com/product/other-P999?skuId=2890044').price, undefined);
  assert.equal(extractProduct(html.replace('"$175.00"', '"€175.00"').replace('"$122.50"', '"€122.50"'), source).price, undefined);
});

test("Macy's: offers naming a colour and size become the options; bare sold-out offers are left out", () => {
  const source = 'https://www.macys.com/shop/product/polo-jacket?ID=26244617';
  const offer = (size, price) => ({'@type': 'Offer', itemOffered: {'@type': 'IndividualProduct', color: 'Sweet Tomato', size}, SKU: 'S' + size, price, priceCurrency: 'USD', availability: 'http://schema.org/InStock'});
  const html = ld({'@type': 'Product', name: 'Quilted Jacket', url: source, brand: {name: 'Polo Ralph Lauren'}, offers: [offer('L', '348.00'), offer('M', '348.00'), {'@type': 'Offer', SKU: 'X', availability: 'http://schema.org/OutOfStock'}]});
  const result = extractProduct(html, source);
  assert.equal(result.price, 348);
  assert.deepEqual(result.variants.map(v => [v.label, v.size, v.price]), [['Sweet Tomato · L', 'L', 348], ['Sweet Tomato · M', 'M', 348]]);
  // A priced offer without an option name is not guessed at.
  const unnamed = ld({'@type': 'Product', name: 'Quilted Jacket', url: source, offers: [offer('L', '348.00'), {'@type': 'Offer', price: '10', priceCurrency: 'USD'}]});
  assert.deepEqual(extractProduct(unnamed, source).variants, []);
});

test("Macy's: the category comes from the page's breadcrumbs, not from a multi-department crumb or the title", () => {
  const source = 'https://www.macys.com/shop/product/polo-jacket?ID=26244617';
  const crumbs = (...names) => ({'@type': 'BreadcrumbList', itemListElement: names.map((name, index) => ({'@type': 'ListItem', position: index + 1, name}))});
  const product = {'@type': 'Product', name: "Men's Quilted Polo Sportsman Jacket", category: "Men's Fashion, Shoes & Accessories", url: source, offers: {'@type': 'Offer', price: '348.00', priceCurrency: 'USD'}};
  // Without crumbs the top-level category ("Shoes") made a jacket footwear.
  assert.equal(extractProduct(ld([crumbs("Men's Fashion, Shoes & Accessories", 'Coats & Jackets'), product]), source).category, 'Одежда');
  assert.equal(extractProduct(ld([crumbs('Women', 'Shoes', 'Polo Ralph Lauren'), {...product, name: 'Hanford Loafer'}]), source).category, 'Обувь');
  // Crumbs that name no department leave the old guess in place.
  assert.equal(extractProduct(ld([crumbs('Home', 'Sale'), {...product, name: 'Leather Sneakers', category: ''}]), source).category, 'Обувь');
});

test('New Balance: a group that is the linked listing prices its sizes when they all cost the same', () => {
  const source = 'https://www.newbalance.com/pd/fuelcell-rebel-v5/MFCXV5_RU-FTW-838113.html';
  const size = (value, price) => ({'@type': 'Product', name: 'FuelCell Rebel v5', color: 'SATSUMA ORANGE', size: value, sku: 'MFCX5IM-' + value, offers: {'@type': 'Offer', url: `https://www.newbalance.com/pd/fuelcell-rebel-v5/MFCX5IM-${value}.html`, price, priceCurrency: 'USD', availability: 'https://schema.org/InStock'}});
  const group = sizes => ld({'@type': 'ProductGroup', name: 'FuelCell Rebel v5', url: source, '@id': source, brand: {name: 'New Balance'}, hasVariant: sizes});
  const result = extractProduct(group([size('7', '144.99'), size('8', '144.99')]), source);
  assert.equal(result.price, 144.99);
  assert.equal(result.currency, 'USD');
  assert.deepEqual(result.variants.map(v => v.size), ['7', '8']);
  // Different prices per size: no single price for the listing.
  assert.equal(extractProduct(group([size('7', '144.99'), size('8', '99.99')]), source).price, undefined);
});

test('New Balance imports the selected SKU and every in-stock size and width from its model', async () => {
  const base = 'https://www.newbalance.com/pd/fuelcell-rebel-v5/';
  const source = base + 'MFCXLC5-2E-16.html', model = base + 'MFCXV5-50690.html';
  const image = style => 'https://nb.scene7.com/is/image/NB/' + style.toLowerCase() + '_nb_02_i';
  const child = (sku, size, color, price, inStock = true) => ({
    '@type': 'Product', name: 'FuelCell Rebel v5', sku, size, color, image: image(sku.split('-')[0]),
    offers: {'@type': 'Offer', url: base + sku + '.html', price, priceCurrency: 'USD', availability: 'https://schema.org/' + (inStock ? 'InStock' : 'OutOfStock')},
  });
  const exact = child('MFCXLC5-2E-16', '16', 'BLACK', 110.19);
  const detail = `<link href="${model}" rel="canonical">${ld({...exact, url: source, productID: exact.sku})}`;
  const siblings = [
    child('MFCXLD5-D-07', '7', 'RAINCLOUD', 120),
    child('MFCXLC5-D-09', '9', 'BLACK', 99),
    child('MFCXLC5-2E-09', '9', 'BLACK', 110.19),
    child('MFCXLC5-2E-17', '17', 'BLACK', 110.19, false),
  ];
  const group = hasVariant => ld({'@type':'ProductGroup',name:'FuelCell Rebel v5',url:model,productGroupID:'MFCXV5-50690',hasVariant});
  const calls = [];
  const fetcher = async input => {
    calls.push(String(input));
    return page(String(input) === source ? detail : group([...siblings, exact]));
  };
  const imported = await fetchProduct(source, fetcher);
  assert.deepEqual(calls, [source, model]);
  assert.equal(imported.selectedVariantId, exact.sku);
  assert.equal(imported.selectedVariantColor, 'BLACK');
  assert.equal(imported.price, 110.19);
  assert.equal(imported.image, exact.image);
  assert.deepEqual(imported.colorwayImages.map(item => item.images[0]), [image('MFCXLD5'), image('MFCXLC5')]);
  assert.deepEqual(imported.variants.filter(item => item.color === 'BLACK').map(v => [v.size, v.options.find(o => o.name === 'Width').value, v.price]), [['9','D',99], ['9','2E',110.19], ['16','2E',110.19]]);
  assert.ok(imported.variants.every(v => v.available && v.availabilityKnown));

  const modelImport = await fetchProduct(model, fetcher);
  assert.equal(modelImport.image, image('MFCXLD5'), 'model image comes from its first available colorway');
  assert.equal(modelImport.variants.length, 4);
  const doubleBlack = await fetchProduct(source, async input => page(String(input) === source ? detail :
    group([...siblings, exact, child('MFCXLO5-2E-16', '16', 'BLACK', 109)])));
  assert.equal(doubleBlack.selectedVariantColor, 'BLACK (MFCXLC5)');
  assert.notEqual(doubleBlack.colorwayImages.find(item => item.color === 'BLACK (MFCXLO5)').images[0], doubleBlack.image);
  assert.deepEqual(doubleBlack.variants.filter(item => item.size === '16').map(v => v.color), ['BLACK (MFCXLC5)', 'BLACK (MFCXLO5)']);
  const unrelated = await fetchProduct(source, async input => page(String(input) === source ? detail : group(siblings)));
  assert.equal(unrelated.image, exact.image);
  assert.notEqual(unrelated.variantScope, 'group', 'a claimed parent must actually list the requested SKU');
  assert.equal(newBalanceModelUrl(detail.replace(model, 'https://example.com/pd/fuelcell-rebel-v5/MFCXV5-50690.html'), new URL(source)), undefined);
});

test("Levi's: a stray array among a group's children does not hide the linked child's price", () => {
  const source = 'https://www.levi.com/US/en_US/jeans/p/0057U0007';
  const html = ld([{'@type': 'ProductGroup', name: "501 Loose Men's Jeans", brand: {name: 'Levi'}, hasVariant: [
    {'@type': 'Product', name: "501 Loose Men's Jeans", color: 'Medium Wash', '@id': source, offers: {'@type': 'Offer', url: source, price: '77.0', priceCurrency: 'USD', availability: 'https://schema.org/InStock'}},
    [{url: 'https://www.levi.com/US/en_US/jeans/p/0057U0008'}],
  ]}]);
  const result = extractProduct(html, source);
  assert.equal(result.price, 77);
  assert.equal(result.currency, 'USD');
});

test('the gateway gets a long turn for browser stores and for slow plain pages like Amazon only', async () => {
  const { needsLongGatewayTurn } = await import('../lib/importer/stores.ts');
  assert.equal(needsLongGatewayTurn('www.amazon.com'), true);
  assert.equal(needsLongGatewayTurn('www.amazon.de'), true);
  assert.equal(needsLongGatewayTurn('us.puma.com'), true, 'PUMA US answers the gateway in 0.5–6 s');
  assert.equal(needsLongGatewayTurn('www.sephora.com'), true);
  assert.equal(needsLongGatewayTurn('www.nike.com'), false);
});
