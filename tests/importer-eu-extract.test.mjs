import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProduct, pageStructuredCurrency } from '../lib/importer/extract.ts';

// Shapes read from the European stores' live pages on 8.12.2026, reduced to the fields the reader uses.
const page = (...blocks) => `<html><head><title>x</title></head><body>${blocks.map(block => `<script type="application/ld+json">${JSON.stringify(block)}</script>`).join('')}</body></html>`;

test('Geox: an offer with "url": {} names no page, so the sole product is the linked one', () => {
  const url = 'https://www.geox.com/de-DE/langer_parka-nachtblau-aerantis_herr-M6628WT3211F1624.html';
  const extracted = extractProduct(page({'@context': 'http://schema.org/', '@type': 'Product', name: 'AERANTIS HERR', sku: 'M6628WT3211F1624',
    image: ['https://geox-cdn.thron.com/a.jpg'], offers: {url: {}, '@type': 'Offer', priceCurrency: 'EUR', price: '341.25', availability: 'http://schema.org/InStock'}}), url);
  assert.equal(extracted.title, 'AERANTIS HERR');
  assert.equal(extracted.price, 341.25);
  assert.equal(extracted.currency, 'EUR');
  assert.equal(extracted.country, 'Германия');
});

test('Calvin Klein EU: "Offers" with a capital O is read as the offers', () => {
  const url = 'https://www.calvinklein.de/ck-nyc-grafik-t-shirt-mit-rundhalsausschnitt-lv04re834g8mn';
  const extracted = extractProduct(page({'@context': 'https://schema.org', '@type': 'Product', name: 'CK NYC Grafik-T-Shirt', sku: 'LV04RE834G8MN', color: 'PIRATE BLACK',
    Offers: [{'@type': 'Offer', url, sku: '8721224411466', price: '27.00', priceCurrency: 'EUR', availability: 'InStock'}, {'@type': 'Offer', url, sku: '8721224411473', price: '27.00', priceCurrency: 'EUR', availability: 'InStock'}]}), url);
  assert.equal(extracted.price, 27);
  assert.equal(extracted.currency, 'EUR');
});

test('Lacoste: the product names the bare page in mainEntityOfPage and its default colour in url and offers', () => {
  const url = 'https://www.lacoste.com/de/lacoste/herren/bekleidung/poloshirts/kurze-aermel/L1212-00.html';
  const extracted = extractProduct(page({'@context': 'https://schema.org/', '@type': 'Product', name: 'Classic Fit-Polohemd L.12.12 Original', url: url + '?color=166', mainEntityOfPage: url,
    offers: [{'@type': 'Offer', url: url + '?color=166', priceCurrency: 'EUR', sku: '3570671739525', price: 110}]}), url);
  assert.equal(extracted.price, 110);
  assert.equal(extracted.currency, 'EUR');
  // Another page's product is still never borrowed.
  const other = extractProduct(page({'@type': 'Product', name: 'Other', url: 'https://www.lacoste.com/de/other/L9999-00.html', offers: {'@type': 'Offer', url: 'https://www.lacoste.com/de/other/L9999-00.html', price: 50, priceCurrency: 'EUR'}},
    {'@type': 'Product', name: 'Second', url: 'https://www.lacoste.com/de/second/L8888-00.html', offers: {'@type': 'Offer', price: 60, priceCurrency: 'EUR'}}), url);
  assert.equal(other.price, undefined);
});

test('Foot Locker UK: the linked product\'s one offer drops the /en/ of the page and is still its price', () => {
  const url = 'https://www.footlocker.co.uk/en/product/nike-air-max-tuned-1-spider-web-men-shoes/314205971204.html';
  const extracted = extractProduct(page({'@context': 'https://schema.org', '@type': 'Product', '@id': 'https://www.footlocker.co.uk/product/model/nike-air-max-tuned-1/209928.html', url, name: 'Nike Air Max Tuned 1',
    offers: [{'@type': 'Offer', url: 'https://www.footlocker.co.uk/product/nike-air-max-tuned-1-spider-web-men-shoes/314205971204.html', price: 184.99, priceCurrency: 'GBP', availability: 'https://schema.org/InStock'}]}), url);
  assert.equal(extracted.price, 184.99);
  assert.equal(extracted.currency, 'GBP');
  assert.equal(extracted.country, 'Великобритания');
});

test('ECCO: the colour in the path picks its own sizes; a variant node that declares the group is not another product', () => {
  const url = 'https://de.ecco.com/produkt/ecco-soft-7/430004/01001';
  const size = (colour, size, price, stock) => ({'@type': 'Product', name: `ECCO SOFT 7 - ${size}`, sku: `${colour}${size}`, inProductGroupWithID: '430004', color: colour === '01001' ? 'Schwarz' : 'Braun',
    size: {'@type': 'SizeSpecification', name: size}, url: `https://de.ecco.com/produkt/ecco-soft-7/430004/${colour}?size=${size}&system=EU`,
    offers: {'@type': 'Offer', url: `https://de.ecco.com/produkt/ecco-soft-7/430004/${colour}?size=${size}&system=EU`, priceCurrency: 'EUR', price: price, availability: stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'}});
  const group = {'@type': 'ProductGroup', '@id': '#productgroup-430004', productGroupID: '430004', url, name: 'ECCO SOFT 7 Ledersneaker', brand: {'@type': 'Brand', name: 'ECCO'},
    variesBy: ['https://schema.org/color', 'https://schema.org/size'],
    hasVariant: [size('02001', '39', '140.00', true), size('02001', '40', '140.00', true), size('01001', '39', '150.00', true), size('01001', '40', '150.00', false)]};
  const selected = {...size('01001', '39', '150.00', true), isVariantOf: {'@id': '#productgroup-430004'}, review: []};
  const extracted = extractProduct(page({'@context': 'https://schema.org', '@graph': [group, selected]}), url);
  assert.equal(extracted.price, 150, 'the linked colour 01001, not the other colour at 140');
  assert.equal(extracted.currency, 'EUR');
  assert.equal(extracted.variants.length, 2, 'only the linked colour’s sizes');
  assert.deepEqual(extracted.variants.filter(item => item.price === 150).map(item => item.size), ['39', '40']);
});

test('the page\'s structured data names its currency only when it names exactly one', () => {
  assert.equal(pageStructuredCurrency(page({'@type': 'Product', offers: {priceCurrency: 'EUR'}}, {'@type': 'Offer', priceCurrency: 'EUR'})), 'EUR');
  assert.equal(pageStructuredCurrency(page({'@type': 'Product', offers: [{priceCurrency: 'EUR'}, {priceCurrency: 'CHF'}]})), undefined);
  assert.equal(pageStructuredCurrency('<meta property="product:price:currency" content="GBP">'), 'GBP');
  assert.equal(pageStructuredCurrency('<p>no data</p>'), undefined);
});
