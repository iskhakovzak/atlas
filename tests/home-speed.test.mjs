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
  assert.match(rail, /const \[preview,setPreview\]=useState<HomeCatalogPreview\|null>\(initialPreview\);/, 'the server rail is the first state on both sides');
  assert.match(rail, /if\(initialPreview\)\{queueMicrotask\(\(\)=>applyPublicPricing\(initialPreview\.pricing\)\);return;\}\r?\n\s*const controller=new AbortController\(\);/);
});

test('the page preloads the first rail photo as the very file its card picks, and that card loads it at once', async () => {
  const { homeRailLeadPhoto, homeRailPhotoSizes, homeRailEagerCards } = await import('../lib/market/catalog-teaser.ts');
  const { sizedImage, sizedSrcSet } = await import('../lib/market/image-size.ts');
  assert.equal(homeRailLeadPhoto(null), null);
  assert.equal(homeRailLeadPhoto(preview('/demo/shoe.jpg')), null, 'a local demo photo is not preloaded');
  const photo = 'https://i.ebayimg.com/images/g/ipcAAeSwqR5q33EK/s-l1600.jpg';
  const lead = homeRailLeadPhoto(preview(photo, 'https://m.media-amazon.com/images/I/a._AC_SL1500_.jpg'));
  // ProductImage asks for `size` 600 with this srcset; the same sizes on both sides make the browser pick the same file.
  assert.deepEqual(lead, { href: sizedImage(photo, 600), imageSrcSet: sizedSrcSet(photo, 600), imageSizes: homeRailPhotoSizes });
  assert.match(lead.imageSrcSet, /s-l300\.webp 300w, .*s-l640\.webp 600w$/);
  assert.equal(homeRailEagerCards, 2);
  assert.equal(homeRailPhotoSizes, '(min-width: 1024px) 260px, (min-width: 761px) 24vw, calc(42vw - 13px)');

  const page = source('app/page.tsx');
  assert.match(page, /if \(lead\) preload\(lead\.href, \{ as: 'image', imageSrcSet: lead\.imageSrcSet, imageSizes: lead\.imageSizes, fetchPriority: 'high', referrerPolicy: 'no-referrer' \}\);/);
  // The preload must carry the card's referrer policy, or the browser fetches the photo a second time.
  assert.match(source('app/market-ui.tsx'), /referrerPolicy="no-referrer"/);
  assert.match(source('app/catalog-teaser.tsx'), /priority=\{index === 0 \? 'high' : index < homeRailEagerCards \? 'eager' : undefined\} photoSizes=\{homeRailPhotoSizes\}/);
  assert.match(source('app/catalog-card.tsx'), /<span className="find-photo"><ProductImage product=\{product\} decorative locale=\{locale\} priority=\{priority\} sizes=\{photoSizes\} \/><\/span>/);
});

test('the rail is part of the home page: rendered by the server in the shell, not a lazy boundary streamed out of line', () => {
  const rail = source('app/home-catalog.tsx');
  assert.match(rail, /^import \{CatalogTeaser\} from '\.\/catalog-teaser';$/m);
  // React 19 streams a large lazy boundary out of line and reveals it 300 ms after the first paint, or only once a
  // background tab is shown; an update before its chunk arrived left a hidden copy of the rail in the page.
  assert.doesNotMatch(rail, /lazy\(|<Suspense/);
  assert.match(rail, /\{!railReady\?<RailSkeleton\/>:showTeaser&&<CatalogTeaser select=\{setSelected\} preview=\{previewForRail\}\/>\}/);
  // The cards' styles are linked by the page, so the server HTML is styled before any script runs.
  assert.match(source('app/page.tsx'), /^import '\.\/styles\/catalog-cards\.css';$/m);
});
