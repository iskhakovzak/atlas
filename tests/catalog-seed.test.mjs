// /catalog and /stores render with the public catalog from the server (14.10.2026): the first HTML has the final grid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogSeed, catalogSeedMaxChars, storeCatalogSeed } from '../lib/market/catalog-seed.ts';
import { catalogCountsBySlug, productStoreSlug, storeProductIds } from '../lib/market/store-pages.ts';
import { collectionPage } from '../lib/seo/structured-data.ts';
import { productPath } from '../lib/seo/routes.ts';
import { importDraft, initialCatalog, publicCatalog } from '../lib/market/catalog-editor.ts';
import { publicCatalogList } from '../lib/market/catalog-list.ts';
import { readCatalogQuery } from '../lib/market/catalog-query.ts';
import { tariff } from '../lib/market/domain.ts';
import { routeHarness } from './support/route-harness.mjs';

const root = new URL('../', import.meta.url);
const source = (file) => readFileSync(new URL(file, root), 'utf8').replace(/\r\n/g, '\n');
const now = Date.parse('2026-10-14T09:00:00Z');

test('the seed is what GET /api/catalog answers: the public catalog and the tariff without its author', () => {
  const document = initialCatalog();
  const pricing = { ...tariff, managedBy: 'operator@example.com' };
  const seed = catalogSeed(document, pricing, now);
  assert.ok(seed);
  // The public list (3 November 2026): no options, galleries or descriptions (lib/market/catalog-list.ts).
  assert.deepEqual({ products: seed.products, collections: seed.collections }, publicCatalogList(publicCatalog(document, pricing, now)));
  assert.ok(seed.products.every((product) => product.listing === true && product.sourceVariants === undefined && product.sourceImages === undefined));
  assert.equal('managedBy' in seed.pricing, false);
  assert.ok(seed.products.length > 0);
  assert.ok(JSON.stringify(seed).length <= catalogSeedMaxChars);
});

test('nothing published or a catalog too large to inline: the page loads it in the browser as before', () => {
  assert.equal(catalogSeed({ ...initialCatalog(), entries: [] }, tariff, now), null);
  const base = initialCatalog();
  const many = { ...base, entries: Array.from({ length: 40 }, (_, copy) => base.entries.map((entry) => ({ ...entry, id: `${entry.id}-${copy}` }))).flat() };
  assert.ok(JSON.stringify(publicCatalog(many, tariff, now)).length > catalogSeedMaxChars, 'the fixture is over the limit');
  assert.equal(catalogSeed(many, tariff, now), null);
});

test('the server reads the seed as the API does; /stores passes it on, /catalog only its first page', () => {
  const data = source('lib/market/initial-data.ts');
  assert.match(data, /const \{catalog,pricing\}=await loadPublicCatalog\(\);\s*return catalogSeedFromList\(catalog\.list\(\),pricing\);/);
  assert.match(source('app/api/catalog/route.ts'), /await loadPublicCatalogList\(\)/);
  // /catalog keeps loading the whole catalog in the browser: inlined, Lighthouse's mobile simulation scored it 79 instead
  // of 85 (14.10.2026). Since 2 November 2026 only the first page's cards are in the HTML (tests/catalog-first-page.test.mjs).
  const catalogPage = source('app/catalog/page.tsx');
  assert.doesNotMatch(catalogPage, /CatalogSeed|initialPublicCatalog/);
  assert.match(catalogPage, /return <Marketplace view="products"><CatalogView mode="catalog" initial=\{initial\} firstPage=\{firstPage\} lang=\{typeof params\.lang === \x27string\x27 \? params\.lang : undefined\} \/><\/Marketplace>;/);
  assert.match(source('app/stores/page.tsx'), /<CatalogSeed value=\{await initialPublicCatalog\(\)\}><Marketplace view="stores"><StoresDirectory\/><\/Marketplace><\/CatalogSeed>/);
});

test('until the provider takes the seed over, the pages under it see the seed as a finished catalog', () => {
  const store = source('lib/market/store.tsx');
  assert.match(store, /c&&seed&&\(seed\.scope\|\|c\.catalogSeed!==seed\)\?\{\.\.\.c,catalogProducts:seed\.products,collections:seed\.collections,catalogReady:true,catalogError:'',loadCatalog:seededLoad\}:c/);
  // Taking it over marks the catalog as loaded, so no page asks /api/catalog for it again.
  assert.match(store, /const adoptCatalog=useCallback\(\(seed:CatalogSeedValue\)=>\{\n  catalogLoaded\.current=true;/);
  // One store's part of the catalog (/stores/[slug]) is never taken over as the whole one.
  assert.match(store, /useEffect\(\(\)=>\{if\(value&&!value\.scope&&adopt\)adopt\(value\)\},\[value,adopt\]\);/);
  // The client keeps only the type: the catalog editor and Zod stay on the server.
  assert.match(store, /^import type \{CatalogSeedValue\} from '\.\/catalog-seed';$/m);
});

// Review of stage 8 (1 November 2026): the whole catalog went over the limit at about 50 products, and a store page then
// had no products in its HTML and no CollectionPage. It now takes only its own store's part, and lists the ids from the
// whole catalog.
test('a store page gets its own store’s part of the catalog and its CollectionPage even when the whole catalog is too large', () => {
  const base = initialCatalog();
  const many = { ...base, entries: Array.from({ length: 40 }, (_, copy) => base.entries.map((entry) => ({ ...entry, id: `${entry.id}-${copy}` }))).flat() };
  const catalog = publicCatalog(many, tariff, now);
  assert.equal(catalogSeed(many, tariff, now), null, 'the whole catalog does not fit');
  const counts = catalogCountsBySlug(catalog.products);
  // The smallest store with products: its part fits.
  const [slug, count] = [...counts].sort((a, b) => a[1] - b[1])[0];
  const seed = storeCatalogSeed(catalog, { ...tariff, managedBy: 'operator@example.com' }, slug, productStoreSlug);
  assert.ok(seed, 'one store’s part fits');
  assert.equal(seed.scope, slug);
  assert.equal(seed.products.length, count);
  assert.ok(seed.products.every((product) => productStoreSlug(product) === slug));
  assert.equal('managedBy' in seed.pricing, false);
  const ids = new Set(seed.products.map((product) => product.id));
  assert.ok(seed.collections.every((collection) => collection.productIds.length > 0 && collection.productIds.every((id) => ids.has(id))), 'collections cut down to this store');
  const productIds = storeProductIds(catalog.products, slug);
  assert.deepEqual(productIds, seed.products.map((product) => product.id));
  const page = collectionPage({ path: '/stores/' + slug, requested: 'ru', name: slug, itemPaths: productIds.map(productPath) });
  assert.equal(page.mainEntity.numberOfItems, count);
  // A store without catalog products gets an empty part: the page shows its header at once, without /api/catalog.
  const none = storeCatalogSeed(catalog, tariff, 'no-such-store', productStoreSlug);
  assert.deepEqual({ products: none.products, collections: none.collections, scope: none.scope }, { products: [], collections: [], scope: 'no-such-store' });
  // A part still too large to inline falls back to the browser load, like the whole catalog.
  const [big] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const oneStore = { products: catalog.products.filter((product) => productStoreSlug(product) === big), collections: [] };
  const huge = { products: Array.from({ length: 200 }, (_, n) => oneStore.products.map((product) => ({ ...product, id: `${product.id}-x${n}` }))).flat(), collections: [] };
  assert.equal(storeCatalogSeed(huge, tariff, big, productStoreSlug), null);
});

test('the store page lists its products from the whole catalog, and its seed is scoped', () => {
  const page = source('app/stores/[slug]/page.tsx');
  assert.match(page, /const itemPaths = productIds\.map\(productPath\);/);
  assert.match(page, /<CatalogView mode="catalog" initial=\{initial\} firstPage=\{firstPage\?\.\(initial, locale\)\}/);
});

test('a store over the seed limit supplies its scoped, filtered first page without sending the full catalog', async (t) => {
  const h = routeHarness();
  t.after(() => h.db.sqlite.close());
  const checkedAt = Date.now();
  const entry = (index, sourceUrl) => {
    const draft = importDraft({
      title: `Test running shoes ${index}`, sourceUrl, brand: 'Nike', category: 'Обувь',
      image: 'https://i.ebayimg.com/images/g/test/s-l960.jpg', currency: 'USD', price: 50 + index, warnings: [],
      variants: [{ id: '9', label: 'US 9', size: '9', available: true, availabilityKnown: true, price: 50 + index }],
    }, [], 'США', checkedAt);
    return { id: `test-${index}`, draft, published: draft, publishedAt: checkedAt };
  };
  const entries = Array.from({ length: 400 }, (_, index) => entry(index, `https://www.ebay.com/itm/${100000000000 + index}`));
  entries.push(entry(-1, 'https://www.nike.com/t/test-shoes'));
  const settings = h.db.sqlite.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)');
  settings.run('catalog', JSON.stringify({ revision: 1, entries, collections: [], bundledSyncDisabled: true }), checkedAt, 'fixture');
  settings.run('pricing', JSON.stringify({ ...tariff, fxSource: 'manual' }), checkedAt, 'fixture');

  const { storeCatalog } = await h.route('lib/market/initial-data.ts');
  const store = await storeCatalog('ebay');
  assert.equal(store.seed, null);
  assert.equal(store.counts.get('ebay'), 400);
  assert.equal(store.productIds.length, 400);
  const { items, singleStore } = store.firstPage(readCatalogQuery('cat=shoes&sort=cheap'), 'en');
  assert.equal(singleStore, true);
  assert.deepEqual(items.map(({ product }) => product.id), entries.slice(0, 24).map(({ id }) => id));
  assert.ok(items.every(({ product }) => product.listing && product.sourceVariants === undefined));
  assert.equal(store.firstPage(readCatalogQuery('page=2'), 'en').items, null);
  assert.equal(store.firstPage(readCatalogQuery('q=out-of-fixture'), 'en').items, null);

  const small = await storeCatalog('nike');
  assert.equal(small.seed.products.length, 1);
  assert.equal(small.firstPage, null);
  await h.settle();
});
