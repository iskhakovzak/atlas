import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { storeGuides } from '../lib/market/store-guides.ts';
import { popularBrandKeys, storeBrands } from '../lib/market/store-brands.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const languages = ['ru', 'uz', 'en'];
const texts = (guide) => [guide.lead, ...guide.fit, ...guide.before, ...guide.mistakes, ...guide.cheaper, ...guide.faq.flatMap((item) => [item.q, item.a])];

// Buying guides on the most popular stores' pages (owner, 15.12.2026).
test('guides exist for the popular stores and every key is a store page', () => {
  const keys = Object.keys(storeGuides);
  assert.ok(keys.length >= 8, 'at least eight guides');
  const brands = new Set(storeBrands.map((brand) => brand.key));
  for (const key of keys) {
    assert.ok(brands.has(key), `${key} is a store in the list`);
    assert.ok(popularBrandKeys.includes(key), `${key} is a popular store`);
  }
});

test('every guide says the same in three languages, in short points', () => {
  for (const [key, guide] of Object.entries(storeGuides)) {
    for (const language of languages) {
      const text = guide[language];
      assert.ok(text.lead.trim().length > 20, `${key}/${language} lead`);
      assert.ok(text.fit.length === 0 || (text.fit.length >= 3 && text.fit.length <= 5), `${key}/${language} fit`);
      assert.ok(text.before.length >= 3 && text.before.length <= 4, `${key}/${language} before`);
      assert.equal(text.mistakes.length, 3, `${key}/${language} mistakes`);
      assert.ok(text.cheaper.length >= 2 && text.cheaper.length <= 3, `${key}/${language} cheaper`);
      assert.ok(text.faq.length >= 3 && text.faq.length <= 4, `${key}/${language} faq`);
      for (const point of [...text.fit, ...text.before, ...text.mistakes, ...text.cheaper]) assert.ok(point.length <= 240, `${key}/${language}: ${point}`);
      for (const item of text.faq) assert.ok(item.a.length <= 420, `${key}/${language}: ${item.q}`);
    }
    // The same number of points in every language: the translations say the same thing.
    for (const block of ['fit', 'before', 'mistakes', 'cheaper', 'faq'])
      assert.equal(new Set(languages.map((language) => guide[language][block].length)).size, 1, `${key} ${block}`);
  }
});

test('guides keep to what Atlas does: no store promo codes, no box removal, no tariff figures, no competitors', () => {
  for (const [key, guide] of Object.entries(storeGuides)) {
    const all = languages.flatMap((language) => texts(guide[language])).join('\n');
    assert.doesNotMatch(all, /промокод|купон|promo ?code|coupon|promokod|kupon/i, `${key}: Atlas has no store promo code field`);
    assert.doesNotMatch(all, /снять коробку|снимем коробку|без коробки отправ|remove the box|qutisiz jo‘nat/i, `${key}: no box removal service`);
    assert.doesNotMatch(all, /\$\s?\d+(?:[.,]\d+)?\s?(?:\/|за|per)\s?(?:кг|kg)|сум\b|so‘m\b|\bUZS\b/i, `${key}: tariffs and sums come from the tariff, not from copy`);
    assert.doesNotMatch(all, /pochtoy|почтой|shopfans|qwintry|cdek/i, `${key}: no competitors`);
    // Uzbek Latin writes o‘ and g‘ with the turned comma, as the rest of the site.
    assert.doesNotMatch(texts(guide.uz).join('\n'), /[OoGg]['’`ʼ]/, `${key}: Uzbek o‘/g‘`);
  }
});

test('the guide is drawn on the server with its questions as FAQPage data', () => {
  const component = source('app/store-guide.tsx');
  assert.doesNotMatch(component, /^['"]use client['"]/m, 'a server component: the dictionary stays on the server');
  assert.match(component, /<JsonLd data=\{faqPage\(guide\.faq\)\} \/>/);
  assert.match(source('app/stores/[slug]/page.tsx'), /<StoreGuide slug=\{brand\.key\} name=\{brand\.name\} locale=\{locale\} \/>/);
  for (const path of ['app/store-page.tsx', 'app/catalog-view.tsx'])
    assert.doesNotMatch(source(path), /store-guides/, `${path} does not pull the guides into the browser bundle`);
});

test('the guide protects size codes before transliterating', () => {
  const component = source('app/store-guide.tsx');
  assert.match(component, /locale === 'oz' \? deep\(keepCodes\(guide\.uz\)\)/);
  assert.match(component, /US\|EU\|UK\|CM/);
});
