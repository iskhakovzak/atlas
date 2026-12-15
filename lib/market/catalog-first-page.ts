import { applyCatalogQuery, catalogItems, paginate, storeHost, type CatalogItem, type CatalogQuery } from './catalog-query.ts';
import { catalogCopy } from './catalog-copy.ts';
import { searchWords } from './catalog-synonyms.ts';
import { courierAllowanceUsd } from './customs.ts';
import type { CatalogCollection } from './catalog-editor.ts';
import type { MerchantFind } from './catalog.ts';
import type { Pricing } from './domain.ts';
import type { Locale } from './i18n.ts';
import { storeSlugOfHost } from './store-pages.ts';

/**
 * The first page of /catalog in the server HTML (owner, 2 November 2026): the 24 cards a guest sees first — name, brand,
 * the sum in soum, the link to /catalog/p/<id> and the photo — so search engines read products, not a skeleton. The page
 * renders them with the same CatalogCard the browser uses, sorted and filtered by the same functions with a guest's
 * context, so the client catalog (one /api/catalog request, as before) takes over the same cards in place: no second
 * request for the page, no swap, no layout shift. The whole catalog is not inlined (that cost the mobile lab score,
 * 14.10.2026); each card carries only the fields the card shows.
 */

/** Cards whose photo loads at once (the first row of the widest common grid, four columns from 1280 px); the rest lazily. */
export const firstPageEager = 4;
/** Of those, the ones asked first (the first row on a phone, two columns). */
export const firstPageHigh = 2;

export type CatalogPageRange = { page: number; pages: number; start: number; end: number; total: number };
export type CatalogFirstView = { items: CatalogItem[] | null; singleStore: boolean; range?: CatalogPageRange };

/** A row with fewer than two merchant brands is hidden by CatalogStoreRow. */
export function catalogHasOneStore(products: readonly MerchantFind[]): boolean {
  const hosts = new Set(products.map(storeHost));
  const stores = new Set([...hosts].map(host => storeSlugOfHost(host) || host));
  return stores.size === 1;
}

/** The two facets the card's kind label needs, or undefined. */
function facetsOf(product: object): { v: number; type?: string; department?: string } | undefined {
  const facets = (product as { facets?: { v?: number; type?: string; department?: string } }).facets;
  if (!facets || (!facets.type && !facets.department)) return undefined;
  return { v: facets.v ?? 1, ...(facets.type ? { type: facets.type } : {}), ...(facets.department ? { department: facets.department } : {}) };
}

/** What CatalogCard reads from an item, nothing else: the card is replaced by the full one when the catalog arrives. */
export function slimCatalogItem(item: CatalogItem): CatalogItem {
  const p = item.product;
  const product = {
    id: p.id, name: p.name, brand: p.brand, category: p.category, image: p.image, usd: p.usd, weight: p.weight, country: p.country,
    ...(p.sourceUrl ? { sourceUrl: p.sourceUrl } : {}),
    ...(p.priceNeedsConfirmation ? { priceNeedsConfirmation: true } : {}),
    ...(p.sourcePrice !== undefined ? { sourcePrice: p.sourcePrice } : {}),
    ...(p.sourceCurrency ? { sourceCurrency: p.sourceCurrency } : {}),
    ...(p.confirmedAt !== undefined ? { confirmedAt: p.confirmedAt } : {}),
    ...(p.sourceSellerId ? { sourceSellerId: p.sourceSellerId } : {}),
    // The card's «Носки для мужчин» reads the type and the department only (product-name.ts kindLabel, 15.12.2026).
    ...(facetsOf(p) ? { facets: facetsOf(p) } : {}),
    // The «from» price and the official eBay store read the options' summary only (lib/market/catalog-summary.ts).
    listing: true,
    ...(p.variantSummary ? { variantSummary: { ...(p.variantSummary.lowestPrice !== undefined ? { lowestPrice: p.variantSummary.lowestPrice } : {}), ...(p.variantSummary.priceSpread ? { priceSpread: true } : {}), ...(p.variantSummary.sellers ? { sellers: p.variantSummary.sellers } : {}) } } : {}),
  } as MerchantFind;
  return {
    product, store: item.store, usd: item.usd, referenceUsd: item.referenceUsd, discount: item.discount, savingsUsd: item.savingsUsd,
    costs: item.costs ? { total: item.costs.total } as NonNullable<CatalogItem['costs']> : null,
    sizes: item.sizes, stockSizes: [], fresh: item.fresh, addedAt: item.addedAt, brand: item.brand, checkedAt: item.checkedAt,
    attrs: item.attrs.color ? { color: item.attrs.color } : {},
    ...(item.topDeal ? { topDeal: true as const } : {}),
  };
}

/** The requested slice in the same order as a guest's browser, with the range for links in the server HTML. */
export function catalogPage(products: MerchantFind[], collections: Array<CatalogCollection & { productIds: string[] }>, pricing: Pricing, query: CatalogQuery, locale: Locale) {
  const context = { dutyLimitUsd: pricing.customsAllowanceUsd ?? courierAllowanceUsd, collections, words: (item: CatalogItem) => [catalogCopy[locale].categories[item.product.category] ?? '', searchWords(item, locale)].join(' ') };
  const list=applyCatalogQuery(catalogItems(products,pricing),query,context);
  const {items,...range}=paginate(list,query.page,query.per);
  return {items:items.length?items.map(slimCatalogItem):null,range:{...range,total:list.length}};
}

export function catalogFirstPage(products: MerchantFind[], collections: Array<CatalogCollection & { productIds: string[] }>, pricing: Pricing, query: CatalogQuery, locale: Locale): CatalogItem[] | null {
  return query.page===1 ? catalogPage(products,collections,pricing,query,locale).items : null;
}
