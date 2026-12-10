import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 10.12.2026: the first product photo is the page's largest paint. The server HTML rendered its slide as loading
// (opacity 0, blur) until the script marked it loaded: on a phone the photo arrived in 0.7 s and was drawn 2.8 s later.
test('the first gallery photo is not hidden while the page waits for its script', () => {
  const gallery = readFileSync(new URL('../app/product-gallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /const \[loaded, setLoaded\] = useState<string\[\]>\(\(\) => photos\.slice\(0, 1\)\);/);
  assert.match(gallery, /loading=\{position === 0 \? 'eager' : 'lazy'\} fetchPriority=\{position === 0 \? 'high' : undefined\}/, 'the first photo is still asked first');
  const css = readFileSync(new URL('../app/styles/catalog-cards.css', import.meta.url), 'utf8');
  assert.match(css, /\.product-gallery-slide\.is-loading \.product-img \{ opacity: 0;/, 'the later photos keep their sheen and fade');
});
