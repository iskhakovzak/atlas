import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogFirstPage, catalogHasOneStore, catalogPage, firstPageEager, firstPageHigh, slimCatalogItem } from '../lib/market/catalog-first-page.ts';
import { catalogListProduct } from '../lib/market/catalog-list.ts';
import { applyCatalogQuery, catalogItems, emptyCatalogQuery, paginate, readCatalogQuery } from '../lib/market/catalog-query.ts';
import { catalogCopy } from '../lib/market/catalog-copy.ts';
import { searchWords } from '../lib/market/catalog-synonyms.ts';
import { courierAllowanceUsd } from '../lib/market/customs.ts';
import { tariff } from '../lib/market/domain.ts';
import { catalogPagingSeo } from '../lib/seo/catalog-paging.ts';
import { publicMetadata } from '../app/route-metadata.ts';

// Owner decision of 2 November 2026: the first page of /catalog is in the server HTML and the browser keeps those cards.
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const now = Date.now();
const find = (index, overrides = {}) => ({
  id: `p${index}`, name: `Sneaker ${index}`, brand: index % 2 ? 'Nike' : 'adidas', category: 'Обувь', country: 'США', weight: 1, usd: 40 + index,
  image: `https://example.com/p${index}.jpg`, sourceUrl: `https://www.nike.com/t/p${index}`, sourceCurrency: 'USD', sourcePrice: 40 + index,
  variants: ['US 9', 'US 10'], sourceVariants: [{ label: 'US 9', size: 'US 9', available: true, price: 40 + index, images: ['https://example.com/a.jpg'] }, { label: 'US 10', size: 'US 10', available: true, price: 41 + index }],
  sourceImages: Array.from({ length: 8 }, (_, n) => `https://example.com/p${index}-${n}.jpg`), declarationDescription: 'x'.repeat(300),
  sourceCheckedAt: now, addedAt: now - index * 1000, referenceUsd: index % 3 ? undefined : 99,
  ...overrides,
});
const products = Array.from({ length: 30 }, (_, index) => find(index + 1));

test('the server catalog pages contain the same products in the same order as the browser', () => {
  const context = { dutyLimitUsd: courierAllowanceUsd, collections: [], words: (item) => [catalogCopy.ru.categories[item.product.category] ?? '', searchWords(item, 'ru')].join(' ') };
  for (const query of [emptyCatalogQuery, readCatalogQuery('?sort=price-asc'), readCatalogQuery('?brand=nike'), readCatalogQuery('?q=sneaker%201')]) {
    const browser = paginate(applyCatalogQuery(catalogItems(products, tariff), query, context), 1, query.per).items.map((item) => item.product.id);
    const server = catalogFirstPage(products, [], tariff, query, 'ru');
    assert.deepEqual(server?.map((item) => item.product.id) ?? [], browser, JSON.stringify(query));
  }
  assert.equal(catalogFirstPage(products, [], tariff, emptyCatalogQuery, 'ru').length, 24, 'the first 24 cards');
  assert.equal(catalogFirstPage(products, [], tariff, readCatalogQuery('?page=2'), 'ru'), null, 'the store fallback still limits itself to the first page');
  assert.equal(catalogFirstPage([], [], tariff, emptyCatalogQuery, 'ru'), null);
  const secondQuery = readCatalogQuery('?page=2');
  const second = catalogPage(products, [], tariff, secondQuery, 'ru');
  const ordered = applyCatalogQuery(catalogItems(products, tariff), secondQuery, context);
  assert.deepEqual(second.items.map((item) => item.product.id), ordered.slice(24).map((item) => item.product.id));
  assert.deepEqual(second.range, { page: 2, pages: 2, start: 24, end: 30, total: 30 });
  assert.deepEqual(catalogPage(products, [], tariff, readCatalogQuery('?page=99'), 'ru').range, second.range);
});

test('only existing clean catalog pages have self canonical URLs and equivalent language pages', () => {
  const second = catalogPagingSeo({page:'2',lang:'ru',utm_source:'newsletter'},true);
  assert.deepEqual(second,{indexable:true,path:'/catalog?page=2'});
  const {alternates}=publicMetadata('catalog','ru','uz',second.path);
  assert.equal(alternates.canonical,'/catalog?page=2&lang=ru');
  assert.equal(alternates.languages['uz-Cyrl'],'/catalog?page=2&lang=oz');
  assert.equal(alternates.languages['x-default'],'/catalog?page=2');
  assert.deepEqual(catalogPagingSeo({page:'1'},false),{indexable:true,path:'/catalog'});
  for(const params of [{page:['2','3']},{page:'02'},{page:'0'},{page:'2',per:'24'},{page:'2',sort:'cheap'},{page:'2',cat:'shoes'},{lang:'invalid'}]){
    assert.deepEqual(catalogPagingSeo(params,true),{indexable:false,path:'/catalog'});
  }
  assert.deepEqual(catalogPagingSeo({page:'3'},false),{indexable:false,path:'/catalog'});
});

test('the server reserves only the quick filter row when the catalog has one merchant brand', () => {
  const amazon = [
    find(1, {sourceUrl:'https://www.amazon.com/dp/B000000001'}),
    find(2, {sourceUrl:'https://www.amazon.de/dp/B000000002'}),
  ];
  assert.equal(catalogHasOneStore(amazon), true);
  assert.equal(catalogHasOneStore([...amazon, products[0]]), false);
  assert.equal(catalogHasOneStore([]), false);
});

test('each card carries only what the card shows, much less than the product', () => {
  // The server page renders the public list (lib/market/catalog-list.ts), as the browser does after it.
  const [item] = catalogItems([catalogListProduct(find(3, { sourceVariants: [{ label: 'US 9', size: 'US 9', available: true, price: 40, sellerId: 'Seller' }, { label: 'US 10', size: 'US 10', available: true, price: 41 }] }))], tariff);
  const slim = slimCatalogItem(item);
  for (const key of ['id', 'name', 'brand', 'category', 'image', 'sourceUrl', 'usd']) assert.equal(slim.product[key], item.product[key], key);
  assert.equal(slim.costs.total, item.costs.total, 'the sum in soum');
  assert.equal(slim.discount, item.discount);
  assert.deepEqual(slim.sizes, item.sizes);
  assert.deepEqual(slim.sizes, ['9', '10']);
  assert.equal(slim.product.sourceImages, undefined);
  assert.equal(slim.product.sourceVariants, undefined);
  assert.equal(slim.product.declarationDescription, undefined);
  // The «from» price and the official eBay store read the summary: the lowest price, the spread and the sellers only.
  assert.equal(slim.product.listing, true);
  assert.deepEqual(slim.product.variantSummary, { lowestPrice: 40, priceSpread: true, sellers: ['seller'] });
  assert.ok(JSON.stringify(slim).length * 2 < JSON.stringify(item).length, `${JSON.stringify(slim).length} vs ${JSON.stringify(item).length}`);
  const page = catalogFirstPage(products, [], tariff, emptyCatalogQuery, 'ru');
  assert.ok(page.every((item) => item.product.listing === true), 'SSR cards always ask for the full product when opened');
  assert.ok(JSON.stringify(page).length < 24 * 1200, `${JSON.stringify(page).length} characters for 24 cards`);
});

test('the page renders the requested cards and linked pager while the catalog feed is loading', () => {
  const page = source('app/catalog/page.tsx');
  assert.match(page, /const firstPage = await loadPage\(catalogQueryString\(initial\),locale\);/);
  assert.match(page, /<CatalogView mode="catalog" initial=\{initial\} firstPage=\{firstPage\}/);
  const view = source('app/catalog-view.tsx');
  assert.match(view, /const serverCards = !catalogReady \? firstPage\?\.items \?\? null : null;/);
  assert.match(view, /store \|\| firstPage\?\.singleStore \? ' quick-only'/);
  assert.match(view, /const gridItems = serverCards \?\? visible;/);
  assert.match(view, /const pager = catalogReady \? \{ \.\.\.paged, total: list\.length \} : firstPage\?\.range;/);
  // One grid element, cards keyed by product: the full cards replace the server ones in place.
  assert.match(view, /gridItems\.map\(\(item, index\) => <CatalogCard key=\{item\.product\.id\}/);
  assert.match(view, /lang=\{language\} select=\{select\}/, 'SSR and hydrated cards open the same sheet');
  assert.doesNotMatch(view, /window\.location\.assign\(/);
  assert.match(view, /\{!catalogReady && !serverCards \? <CatalogSkeleton/);
  // Only the first row loads at once.
  assert.equal(firstPageEager, 4);
  assert.equal(firstPageHigh, 2);
  assert.match(view, /priority=\{\(pager\?\.page \?\? paged\.page\) === 1 && index < firstPageEager \? \(index < firstPageHigh \? 'high' : 'eager'\) : undefined\}/);
  const card = source('app/catalog-card.tsx');
  assert.match(card, /<h3 className="pcard-title"><a href=\{productHref\} onClick=\{openFromLink\}/, 'the name links to /catalog/p/<id>');
  assert.match(card, /<ProductImage product=\{product\} decorative locale=\{locale\} dims priority=\{priority\} sizes=\{cardSizes\} \/>/);
  const image = source('app/market-ui.tsx');
  assert.match(image, /loading=\{priority\?'eager':'lazy'\} fetchPriority=\{priority==='high'\?'high':undefined\} width=\{dims\?size:undefined\} height=\{dims\?size:undefined\}/);
});
