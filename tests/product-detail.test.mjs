import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDraft, serializeDraft, restoreMode } from '../lib/market/link-order-draft.ts';
import { productPath } from '../lib/market/catalog-links.ts';
import { productLd } from '../lib/seo/structured-data.ts';
import { productMetadata } from '../app/route-metadata.ts';
import { productDetailCopy } from '../lib/market/product-detail-copy.ts';
import { singleCatalogColorLabel } from '../lib/market/catalog-facets.ts';
import { productTitle } from '../lib/market/product-name.ts';

// Redesign stage 5 (1 November 2026): one product page for the catalog sheet, /catalog/p/[id] and /order-by-link.
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const now = 1_790_000_000_000;
const link = 'https://kyliecosmetics.com/products/matte-lip-kit';

test('a catalog card shown from its stored data keeps that status in its draft and is always applied again as a choice', () => {
  const raw = serializeDraft({
    done: false, owner: '', pageUrl: link, catalogId: 'find-1', dealId: '', url: link, source: link, name: 'Matte Lip Kit', brand: 'kylie', declaration: '',
    currency: 'USD', amount: '35', shipping: '10', shippingCurrency: 'USD', shippingEstimated: true, foundShipping: null, weight: '0.3', weightBasis: 'catalog',
    weightOrigin: 'Atlas', country: 'США', otherCountry: '', category: 'Красота и уход', variant: 'bare', variants: [{ label: 'bare', available: true, price: 35, color: 'bare' }],
    selectedColor: 'bare', selectedSize: '', image: '', images: [], showSourceForm: false, note: '', verified: false, sourceCheckStatus: 'catalog',
    importedAt: now - 60_000, sourceExpiresAt: undefined, picked: { bare: 1 }, manualQuantity: 1, comment: '',
  }, now);
  const draft = parseDraft(raw, now);
  assert.equal(draft?.sourceCheckStatus, 'catalog');
  assert.equal(restoreMode(draft, now), 'choices', 'a catalog card is never restored as a finished store check');
});

test('the product page address, its metadata and its JSON-LD', () => {
  assert.equal(productPath('find-1'), '/catalog/p/find-1');
  assert.equal(productPath('a b/c', 'en'), '/catalog/p/a%20b%2Fc?lang=en');
  const meta = productMetadata({ id: 'find-1', name: 'Matte Lip Kit', brand: 'Kylie', image: 'https://cdn.example/lip.jpg' }, '649 196 сум', 'ru', 'uz');
  assert.equal(meta.alternates.canonical, '/catalog/p/find-1?lang=ru');
  assert.equal(meta.alternates.languages['x-default'], '/catalog/p/find-1');
  assert.equal(meta.title, 'Kylie Matte Lip Kit');
  assert.match(meta.description, /649 196 сум до Ташкента/);
  assert.deepEqual(meta.robots.index, true);
  assert.equal(meta.openGraph.images[0].url, 'https://cdn.example/lip.jpg');
  const ld = productLd({ id: 'find-1', name: 'Matte Lip Kit', brand: 'Kylie', images: ['https://cdn.example/lip.jpg'], totalSoum: 649196 }, 'ru');
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.url, 'https://atlasmarket.uz/catalog/p/find-1?lang=ru');
  assert.equal(ld.offers.priceCurrency, 'UZS');
  assert.equal(ld.offers.price, 649196);
  assert.equal(ld.offers.availability, undefined, 'stock is never promised');
  assert.equal(ld.aggregateRating, undefined);
  const alias = productLd({ id: 'x', name: 'X', images: [] }, 'uz');
  assert.equal(alias.offers, undefined);
  assert.equal(alias.url, 'https://atlasmarket.uz/catalog/p/x');
  // Without a requested language the address is the canonical one, without ?lang; a photo is listed once.
  const plain = productLd({ id: 'find-1', name: 'Matte Lip Kit', images: ['https://cdn.example/a.jpg', 'https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'], totalSoum: 1 });
  assert.equal(plain['@id'], 'https://atlasmarket.uz/catalog/p/find-1');
  assert.equal(plain.offers.url, 'https://atlasmarket.uz/catalog/p/find-1');
  assert.deepEqual(plain.image, ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg']);
});

test('single-color catalog listings have distinct visible and search titles', () => {
  const variant = { id: 'find-red', name: 'adidas men Mexico DNA T-Shirt', brand: 'adidas' };
  const red = { v: 1, colors: ['red'] };
  const white = { v: 1, colors: ['white'] };
  assert.deepEqual(['ru', 'uz', 'oz', 'en'].map((locale) => singleCatalogColorLabel(red, locale)), ['Красный', 'Qizil', 'Қизил', 'Red']);
  assert.equal(singleCatalogColorLabel(undefined, 'en'), undefined);
  assert.equal(singleCatalogColorLabel({ v: 1, colors: ['red', 'white'] }, 'en'), undefined);
  const redLabel = singleCatalogColorLabel(red, 'en');
  const whiteLabel = singleCatalogColorLabel(white, 'en');
  assert.match(productTitle(variant.name, variant.brand, { color: redLabel }), / · Red$/);
  assert.equal(productTitle('Red shoes', undefined, { color: redLabel }), 'Red shoes');
  assert.match(productMetadata({ ...variant, color: redLabel }, undefined, 'en').title, / · Red$/);
  assert.match(productMetadata({ ...variant, id: 'find-white', color: whiteLabel }, undefined, 'en').title, / · White$/);
  assert.equal(productLd({ ...variant, color: redLabel, images: [] }, 'en').color, 'Red');
  assert.equal(productLd({ ...variant, images: [] }, 'en').color, undefined);
});

test('the product page copy exists in every language, Uzbek "dan" after the sum', () => {
  for (const locale of ['ru', 'uz', 'oz', 'en']) {
    const t = productDetailCopy[locale];
    for (const key of ['toTashkent', 'breakdown', 'item', 'service', 'total', 'about', 'deliveryTitle', 'checkout', 'checkPrice']) assert.ok(t[key], `${locale}.${key}`);
    assert.ok(t.dutyForSelection, `${locale}.dutyForSelection`);
    assert.ok(t.cartDutyAfterAdd, `${locale}.cartDutyAfterAdd`);
    assert.match(t.deliveryWindow(7, 12), /7–12/);
  }
  assert.match(productDetailCopy.ru.deliveryWindow(5, 9), /зарубежного склада.*5–9/);
  assert.match(productDetailCopy.en.deliveryWindow(5, 9), /5–9 business days from the overseas warehouse/);
  assert.doesNotMatch(productDetailCopy.ru.toTashkent, /всё включено/);
  assert.equal(productDetailCopy.uz.from, '');
  assert.equal(productDetailCopy.uz.fromAfter, 'dan');
  assert.match(productDetailCopy.oz.toTashkent, /[А-Яа-яЎўҚқҒғҲҳ]/, 'oz is Cyrillic');
});

test('wiring: the catalog opens the shared product page in place, without asking the store on opening', () => {
  const engine = source('app/global-link-order.tsx');
  assert.match(engine, /export function ProductOrder\(\{ mode = "link", product, inSheet = false, chosenVariant \}/);
  assert.match(engine, /export function GlobalLinkOrder\(\) \{\n  return <ProductOrder \/>;/);
  // A current card is ready from its stored options; a dated one waits for a tap ("Сверить цену").
  assert.match(engine, /if\(seedReady\)\{\n      automaticallyLoaded\.current=loadKey;/);
  assert.match(engine, /if\(datedCatalog\)\{automaticallyLoaded\.current=loadKey;return\}/);
  assert.match(engine, /useClipboardLink\(requestedUrl, !catalogMode\)/, 'the sheet never reads the clipboard');
  // A changed store price still reloads the product with the customer's choice.
  assert.match(engine, /lastActionError\(\)\?\.code === "err_34"\) \{ reapply\.current = currentChoices\(\); void load\(requestedUrl \|\| source\); \}/);
  // After adding: a toast with "Оформить", the page stays (no jump to the cart).
  // The mini-cart card leads on to the cart (app/cart-toast.tsx, 2 November 2026).
  assert.match(engine, /showCartAdded\(\{ title: message,[^\n]*action: pd\.checkout,[^\n]*onAction: \(\) => router\.push\("\/cart"\) \}\);/);
  assert.doesNotMatch(engine, /\n    router\.push\("\/cart"\);/);
  // No tabs: "Из чего сумма" open, "О товаре" and "Доставка" stacked.
  assert.match(engine, /<SumBreakdown sums=\{previewSums\}[^\n]+customs=\{customsPreview\?\.product\}/);
  assert.match(engine, /<ProjectedCartDuty estimate=\{customsPreview\.cartAfterAdd\}/);
  assert.match(engine, /<DetailSection title=\{pd\.about\}/);
  assert.match(engine, /<DetailSection title=\{pd\.deliveryTitle\}/);
  assert.match(source('app/product-detail.tsx'), /<details className="pd-breakdown" open>/);
  const sheet = source('app/product-sheet.tsx');
  // The shown product stays on the sheet while it slides away (2 November 2026).
  // A list card is completed from GET /api/catalog/<id> first (3 November 2026); the page's frame waits meanwhile.
  assert.match(sheet, /const \{full,failed,retry\}=useFullCatalogProduct\(view as MerchantFind\|null\);/);
  assert.match(sheet, /\{full\n\s+\? <ProductOrder key=\{[^}]+\} mode="catalog" product=\{full as MerchantFind\} chosenVariant=\{variant\} inSheet\/>\n\s+: <ProductWaiting product=\{view\} failed=\{failed\} retry=\{retry\}/);
  assert.match(sheet, /const view=product\?\?shown;/);
  assert.doesNotMatch(sheet, /Tabs/);
  const card = source('app/catalog-card.tsx');
  assert.doesNotMatch(card, /findOrderUrl/, 'the card no longer sends "+" and "В корзину" to /order-by-link');
  assert.match(card, /href=\{productHref\} onClick=\{openFromLink\}/);
  const view = source('app/catalog-view.tsx');
  assert.match(view, /window\.history\.pushState\(window\.history\.state, '', productPath\(product\.id, language\)\)/);
  assert.match(view, /if \(pushedItem\.current\) \{ pushedItem\.current = false; window\.history\.back\(\); \}/);
  const page = source('app/catalog/p/[id]/page.tsx');
  assert.match(page, /if \(!found\) notFound\(\);/);
  assert.match(page, /<ProductOrder mode="catalog" product=\{product\} \/>/);
});

test('review fixes: a browsed catalog card leaves no draft, the dated sum is an estimate, the brand is clean, a guest can save', () => {
  const engine = source('app/global-link-order.tsx');
  // A catalog card's draft is written only after an add was tried (or one was left by an earlier try).
  assert.match(engine, /if\(catalogMode&&addTriedFor!==draftKey&&!draftRestored\.current\)return;/);
  assert.match(engine, /if \(catalogMode\) setAddTriedFor\(draftKey\);/);
  // The bottom bar names a dated sum as an estimate, with "≈".
  assert.match(engine, /datedSums \? pd\.approxTotal : heroFrom/);
  assert.match(engine, /\(datedSums \? "≈ " : ""\) \+ formatSum\(heroTotal, lang\)/);
  // The brand line goes through displayBrand, as on the catalog card.
  assert.match(engine, /displayBrand\(brand, storeName,/);
  assert.match(engine, /<p className="pd-brand">\{plateBrand && <StoreBadge brand=\{plateBrand\} size=\{28\} official=\{Boolean\(officialMark\)\}/);
  assert.match(engine, /<span>\{brandLine\}<\/span>/);
  // A guest's heart signs in and saves the card afterwards.
  assert.match(engine, /rememberPendingFavorite\(catalogStorage\(\), guestFavoriteId\)/); // the helper reads the clock (lib/market/catalog-links.ts)
  assert.match(engine, /loginPath\(catalogItemHref\("\/catalog", guestFavoriteId\)\)/);
  const css = source('app/styles/link-pages.css');
  assert.match(css, /\.pd-dated \{ display: grid;/);
  assert.match(css, /\.pd-in-sheet \.pd-dated \.btn \{ display: none; \}/);
  for (const locale of ['ru', 'uz', 'oz', 'en']) assert.ok(productDetailCopy[locale].approxTotal, locale);
  const page = source('app/catalog/p/[id]/page.tsx');
  assert.match(page, /const findProduct = cache\(/, 'one catalog read per request');
  assert.match(page, /<Marketplace view="products" crumb=\{productTitle\(product\.name, product\.brand\)\} crumbPath=\{productPath\(product\.id\)\} consentGhost=\{<ConsentGhost\/>\}>/);
});

test('owner decision 2 November 2026: the bar button has one look on every width, no arrow on the page or in the sheet', () => {
  const engine = source('app/global-link-order.tsx');
  const bar = engine.split('\n').find((line) => line.includes('{awaitingCheck ? <button type="button" className="btn primary" onClick={checkDated}>'));
  assert.ok(bar, 'the pinned bar');
  assert.doesNotMatch(bar, /ArrowRight/, 'no arrow in the bar (check price, choose, add)');
  assert.match(engine, /onClick=\{focusChoice\}>\{nextChoiceText\}<\/button>/, 'the choose button has no arrow in the form either');
  const css = source('app/styles/link-pages.css');
  assert.doesNotMatch(css, /\.(lo-sticky|pd-bar-sheet)[^{]*\.btn > svg:last-child \{ display: none; \}/, 'no width hides an arrow any more');
  assert.match(css, /\.basket-sticky:not\(\.pd-bar\) \.btn > svg \{ display: none; \}/, 'the product bar keeps its spinner on narrow phones');
});

// Audit 8.12.2026: an importer's «Объём» axis read "Size" in English; it is "Volume", as in lib/market/variant-axes.ts.
test('the volume axis is called Volume in English on the order-by-link and product pages', async () => {
  const { axisLabel } = await import('../lib/market/variant-axes.ts');
  const order = readFileSync(new URL('../app/global-link-order.tsx', import.meta.url), 'utf8');
  assert.match(order, /key === "объём" \|\| key === "объем" \? tx\("Объём", "Hajm", "Volume"\)/);
  assert.deepEqual(axisLabel('Объём'), ['Объём', 'Hajm', 'Volume']);
});

// Audit 8.12.2026: a store price in another currency was written the English way for uz/oz ("RON 129.90") next to
// "$129,90"; Uzbek in both scripts now uses the Russian number style everywhere, as usdText and formatPriceUsd do.
test('store prices in other currencies use one number style for ru, uz and oz', () => {
  for (const [file, variable] of [['app/shopping.tsx', 'locale'], ['app/checkout-view.tsx', 'locale'], ['app/global-link-order.tsx', 'lang']]) {
    const text = source(file);
    assert.match(text, new RegExp(`new Intl\\.NumberFormat\\(${variable} === "en" \\? "en-US" : "ru-RU", \\{ style: "currency"`), file);
    assert.doesNotMatch(text, new RegExp(`new Intl\\.NumberFormat\\(${variable} === "ru" \\? "ru-RU" : "en-US", \\{ style: "currency"`), file);
  }
});
