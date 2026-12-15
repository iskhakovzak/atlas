import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { productCautions, productCautionText } from '../lib/market/product-cautions.ts';

// Warnings before ordering (owner, 15.12.2026): US mains voltage and the carrier's 100 ml rule.
test('US appliances with a mains plug get the voltage warning; chargers, phones and other countries do not', () => {
  assert.deepEqual(productCautions({ name: 'Dyson Supersonic Hair Dryer', country: 'США' }), ['voltage']);
  assert.deepEqual(productCautions({ name: 'Ninja Air Fryer 4 qt' }), ['voltage'], 'the country defaults to the USA');
  assert.deepEqual(productCautions({ name: 'KitchenAid Stand Mixer', country: 'США' }), ['voltage']);
  assert.deepEqual(productCautions({ name: 'Anker USB-C Charger 65W', country: 'США' }), []);
  assert.deepEqual(productCautions({ name: 'Apple iPhone 16', country: 'США' }), []);
  assert.deepEqual(productCautions({ name: 'Dyson Supersonic Hair Dryer', country: 'Германия' }), [], 'Europe is 230 V');
});

test('perfume and sprays get the 100 ml rule', () => {
  assert.deepEqual(productCautions({ name: 'Chanel Coco Mademoiselle Eau de Parfum 100ml', country: 'США' }), ['spray']);
  assert.deepEqual(productCautions({ name: "Victoria's Secret Bare Vanilla Body Mist" }), ['spray']);
  assert.deepEqual(productCautions({ name: 'Batiste Dry Shampoo' }), ['spray']);
  assert.deepEqual(productCautions({ name: 'Sample', facets: { type: 'fragrance' } }), ['spray']);
  assert.deepEqual(productCautions({ name: 'adidas Samba OG' }), []);
});

test('every warning reads in all four languages and is shown under the store price', () => {
  for (const caution of ['voltage', 'spray']) for (const locale of ['ru', 'uz', 'en', 'oz']) assert.ok(productCautionText(caution, locale).length > 40, `${caution}/${locale}`);
  assert.match(productCautionText('voltage', 'oz'), /[А-Яа-яЎўҚқҒғҲҳ]/);
  const view = readFileSync(new URL('../app/global-link-order.tsx', import.meta.url), 'utf8');
  assert.match(view, /productCautions\(\{ name, country, facets: seed\?\.facets \}\)/);
});
