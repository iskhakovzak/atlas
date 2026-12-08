import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { isSupportedStoreHost, regionalSubdomains, supportedStoreRoots } from '../lib/importer/stores.ts';
import { storeLogoKeys } from '../lib/market/store-logos.ts';
import {
  brandKey, brandForHost, brandRegions, heroStores, popularBrandKeys, storeBrands, storeCountryNames, storeFocusNames, storefrontLabel, storefrontUrl, unlistedStoreRoots,
} from '../lib/market/store-brands.ts';

test('every allowed store domain belongs to exactly one named brand', () => {
  assert.deepEqual(unlistedStoreRoots, []);
  const roots = storeBrands.flatMap((brand) => brand.storefronts.map((front) => front.root));
  // Country subdomains (de.tommy.com, gb.ecco.com; not the multi-country eu.puma.com) are storefronts of their brand too.
  const subdomains = Object.entries(regionalSubdomains).flatMap(([root, subs]) => subs.filter((sub) => sub !== 'eu').map((sub) => sub + '.' + root));
  assert.deepEqual([...roots].sort(), [...new Set([...supportedStoreRoots, ...subdomains])].sort());
  assert.equal(new Set(storeBrands.map((brand) => brand.key)).size, storeBrands.length);
  for (const brand of storeBrands) {
    assert.ok(brand.name.trim(), brand.key);
    assert.ok(storeFocusNames[brand.focus], brand.key);
    for (const front of brand.storefronts) assert.ok(storeCountryNames[front.country], front.root);
  }
  for (const key of popularBrandKeys) assert.ok(storeBrands.some((brand) => brand.key === key), key);
});

test('country storefronts of one store are grouped and named by country', () => {
  assert.equal(brandKey('amazon.co.uk'), 'amazon');
  assert.equal(brandKey('es.victoriassecret.com'), 'victoriassecret');
  assert.equal(brandKey('perfumeriasprimor.eu'), 'primor');
  assert.equal(brandKey('mi.com'), 'xiaomi');
  assert.equal(brandKey('oldnavy.gap.com'), 'oldnavy');
  assert.equal(brandKey('www.nike.com'), 'nike');
  const amazon = brandForHost('www.amazon.co.jp');
  assert.equal(amazon.storefronts[0].root, 'amazon.com', 'the main storefront comes first');
  assert.deepEqual([...brandRegions(amazon)].sort(), ['asia', 'eu', 'other', 'us']);
  assert.equal(storefrontLabel('amazon.com', 'ru'), 'Amazon');
  assert.equal(storefrontLabel('amazon.co.jp', 'ru'), 'Amazon · Япония');
  assert.equal(storefrontLabel('es.victoriassecret.com', 'uz'), 'Victoria’s Secret · Ispaniya');
  assert.equal(brandForHost('example.com'), undefined);
});

test('the logo list matches the files shipped in public/store-logos', () => {
  const files = readdirSync(new URL('../public/store-logos/', import.meta.url)).filter((name) => name.endsWith('.webp')).map((name) => name.slice(0, -5)).sort();
  assert.deepEqual([...storeLogoKeys].sort(), files);
  for (const key of storeLogoKeys) assert.ok(storeBrands.some((brand) => brand.key === key), `${key} has no brand`);
  assert.ok(storeBrands.filter((brand) => brand.logo).length >= 190, 'most brands have a logo');
});

test('"open the store" links go to the shop, not a search engine or a corporate site', () => {
  assert.equal(storefrontUrl(brandForHost('google.com')), 'https://store.google.com');
  assert.equal(storefrontUrl('sony.com'), 'https://electronics.sony.com');
  assert.equal(storefrontUrl(brandForHost('nike.com')), 'https://nike.com');
  // Every link target is a host the importer accepts, so a copied product link from it works.
  for (const brand of storeBrands) for (const front of brand.storefronts) assert.ok(isSupportedStoreHost(new URL(storefrontUrl(front.root)).host), front.root);
});
test('the eight hero stores (home hero, empty link-order page) are real listed brands, in their order', () => {
  assert.deepEqual(heroStores.map((brand) => brand.key), ['nike', 'zara', 'amazon', 'apple', 'iherb', 'adidas', 'hm', 'sephora']);
  for (const brand of heroStores) assert.ok(storeBrands.includes(brand), brand.key);
});

test('the catalog import can fall back to the store list for where a link ships from', async () => {
  const { storeCountryLabelForUrl } = await import('../lib/market/store-brands.ts');
  assert.equal(storeCountryLabelForUrl('https://tartecosmetics.com/products/bb-blur-tinted-moisturizer-spf-30'), 'США');
  assert.equal(storeCountryLabelForUrl('https://us.puma.com/us/en/pd/suede-classic-sneakers/399781'), 'США');
  assert.equal(storeCountryLabelForUrl('https://www.zara.com/es/en/x-p1.html') !== '', true);
  assert.equal(storeCountryLabelForUrl('https://example.org/item'), '');
  assert.equal(storeCountryLabelForUrl('not a url'), '');
});
