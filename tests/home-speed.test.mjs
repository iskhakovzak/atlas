import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homeRailPhotoOrigins } from '../lib/market/catalog-teaser.ts';

// The home rail of 11.12.2026: its products come with the page, and the browser connects to the photo servers early.
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const preview = (...images) => ({ products: images.map((image, index) => ({ id: `p${index}`, image })), total: images.length, pricing: {} });

test('the rail connects early only to the https photo servers of its first cards, each once, three at most', () => {
  assert.deepEqual(homeRailPhotoOrigins(null), []);
  assert.deepEqual(homeRailPhotoOrigins(preview(
    'https://i.ebayimg.com/images/g/a/s-l1600.jpg',
    'https://i.ebayimg.com/images/g/b/s-l1600.jpg',
    'http://insecure.example/photo.jpg',
    'https://m.media-amazon.com/images/I/a.jpg',
    'https://assets.adidas.com/images/a.jpg',
  )), ['https://i.ebayimg.com', 'https://m.media-amazon.com'], 'the fifth card is past the first screen, the http one is skipped');
  assert.deepEqual(homeRailPhotoOrigins(preview('', 'not a url', undefined)), []);
  assert.deepEqual(homeRailPhotoOrigins(preview(
    'https://a.example/1.jpg', 'https://b.example/1.jpg', 'https://c.example/1.jpg', 'https://d.example/1.jpg',
  )), ['https://a.example', 'https://b.example', 'https://c.example']);
});

test('the home page sends the rail with itself and the rail asks the server only without it', () => {
  const page = source('app/page.tsx');
  assert.match(page, /const preview = await homePreview\(\);/);
  assert.match(page, /for \(const origin of homeRailPhotoOrigins\(preview\)\) preconnect\(origin\);/);
  assert.match(page, /<HomeCatalog initialPreview=\{preview\}\/>/);
  // A broken catalog read must not break the home page: the rail then asks /api/catalog as before.
  assert.match(page, /try \{ const \{ products, pricing \} = await loadPublicCatalogList\(\); return homeCatalogPreview\(products, pricing\); \} catch \{ return null; \}/);
  const rail = source('app/home-catalog.tsx');
  assert.match(rail, /if\(initialPreview\)\{queueMicrotask\(\(\)=>\{applyPublicPricing\(initialPreview\.pricing\);setPreview\(initialPreview\)\}\);return;\}\r?\n\s*const controller=new AbortController\(\);/);
});
