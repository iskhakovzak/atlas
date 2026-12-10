'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownUp, ArrowRight, ChevronDown, Heart, Link2, Search, SlidersHorizontal, Store, X } from 'lucide-react';
import Link from '@/components/site-link';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { TooltipProvider } from '@/components/ui/tooltip';
import { type Product } from '@/lib/market/domain';
import { catalogDeliverySpeed, catalogQuoteSpeed } from '@/lib/market/deals';
import { useMarket } from '@/lib/market/store';
import { useRowAtStart } from '@/lib/market/row-start';
import { dealCopy } from '@/lib/market/deal-copy';
import { catalogCopy } from '@/lib/market/catalog-copy';
import { catalogAllowance } from '@/lib/market/allowance';
import { courierAllowanceUsd } from '@/lib/market/customs';
import { storeBrands } from '@/lib/market/store-brands';
import { storeBySlug, storeSlugOfHost } from '@/lib/market/store-pages';
import { storePath } from '@/lib/seo/routes';
import { signalsFor } from '@/lib/market/catalog-signals';
import { searchWords } from '@/lib/market/catalog-synonyms';
import { browserStorage, clearRecentProducts, readRecentProducts, rememberRecentProduct, itemParam, pendingFavoriteToSave, productPath, takePendingFavorite, withoutItemParam } from '@/lib/market/catalog-links';
import { toast } from '@/lib/market/toast';
import { focusSearchKey, publishCatalogSearch } from '@/lib/market/shell-search';
import { recordShoppingSearch } from '@/lib/market/customer-engagement';
import {
  activeFilterCount, applyCatalogQuery, catalogFacets, catalogItems, catalogQueryString, cartParcelStores, emptyCatalogQuery, filterId,
  paginate, parcelExtra, quickChipActive, quickChips, readCatalogQuery, relaxations, sameCatalogProduct, toggleQuickChip, withoutFilter,
  type CatalogContext, type CatalogItem, type CatalogQuery, type CatalogSort, type QuickChip,
} from '@/lib/market/catalog-query';
import type { Locale } from '@/lib/market/i18n';
import { CatalogCard, CatalogSkeleton } from './catalog-card';
import { CatalogStoreRow } from './catalog-store-row';
import { ActiveFilters, attrLabel, clearedQuery, collectionName, FilterPanel, filterLabel, presentCategories, type Collection } from './catalog-filters';
import { CatalogMore, CatalogPagination } from './catalog-pagination';
import { firstPageEager, firstPageHigh, type CatalogFirstView } from '@/lib/market/catalog-first-page';
import { LazyProductSheet, preloadProductSheet } from './product-sheet-lazy';
import { useSheetSide } from './use-sheet-side';
import { useBackToClose } from '@/components/use-back-to-close';
import {uzText} from '@/lib/market/uz-cyrl';
import {isUzbek} from '@/lib/market/i18n';

// Stores as the directory counts them: brands, with their country storefronts as one store.
const storeCount = storeBrands.length;
type Copy = (typeof catalogCopy)['ru'];

function browseContext(dutyLimitUsd: number, collections: Collection[], locale: Locale): CatalogContext {
  return { dutyLimitUsd, collections, words: (item) => [catalogCopy[locale].categories[item.product.category] ?? '', searchWords(item, locale)].join(' ') };
}

/** Drops `?item=` from the address once its sheet is closed (or its product is gone); the filters stay. */
function dropItemParam() {
  const next = withoutItemParam(window.location.href);
  if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(window.history.state, '', next);
}

function quickLabel(chip: QuickChip, cc: Copy, collections: Collection[], locale: Locale) {
  switch (chip.kind) {
    case 'category': return cc.categories[chip.value] ?? chip.value;
    case 'attr': return attrLabel(chip.key, chip.value, locale);
    case 'discount': return cc.quickOff(chip.value);
    case 'priceMax': return cc.quickPrice(chip.value);
    case 'collection': { const set = collections.find((item) => item.id === chip.value); return set ? collectionName(set, locale) : cc.chip.collection; }
  }
}

function QuickChipButton({ chip, query, setQuery, cc, collections, locale }: { chip: QuickChip; query: CatalogQuery; setQuery: (query: CatalogQuery) => void; cc: Copy; collections: Collection[]; locale: Locale }) {
  return <button type="button" aria-pressed={quickChipActive(query, chip)} onClick={() => setQuery(toggleQuickChip(query, chip))}>{quickLabel(chip, cc, collections, locale)}</button>;
}

/**
 * A store's page (/stores/[slug]): the catalog limited to that store, under the store's own header and above how to order
 * from it. `count` is the server's count of the store's products (null when unknown): with none the page is only the header.
 */
export type CatalogStore = { slug: string; count: number | null; head: ReactNode; foot: ReactNode };

/**
 * The catalog, the saved-products page and a store's page. Filters, sort and page live in the URL (`?cat=shoes&size=9&page=2`),
 * so a selection can be shared and survives a reload; counts next to every option say what it shows.
 */
export function CatalogView({ mode, initial, lang, store, firstPage }: { mode: 'catalog' | 'favorites'; initial?: CatalogQuery; lang?: string; store?: CatalogStore; /** The server's catalog cards and pager, shown until the feed arrives. */ firstPage?: CatalogFirstView | null }) {
  const { state, pricing, ready, status, act, catalogProducts, catalogReady, collections, catalogError, loadCatalog } = useMarket();
  const locale = state.communication.language as Locale;
  const cc = catalogCopy[locale], copy = dealCopy(locale);
  const [query, setQueryState] = useState<CatalogQuery>(initial ?? emptyCatalogQuery);
  const [selected, setSelected] = useState<Product | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [draftFilters, setDraftFilters] = useState<CatalogQuery | null>(null);
  // Back closes the filters on a phone instead of leaving the catalog (components/use-back-to-close.ts).
  useBackToClose(draftFilters !== null, () => setDraftFilters(null));
  const [saving] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const gridRef = useRef<HTMLElement>(null);
  const side = useSheetSide();
  // "Recently viewed": ids kept on this device, read after hydration so the first render matches the server's.
  const [recentIds, setRecentIds] = useState<string[]>([]);
  useEffect(() => { queueMicrotask(() => setRecentIds(readRecentProducts(browserStorage()))); }, []);
  // While a product's sheet is open the address is its own page (/catalog/p/[id]), pushed without a request: back closes
  // the sheet, and a reload or a shared link opens the product page. The filters stay in the catalog entry under it.
  const pushedItem = useRef(false);
  // Carry the explicit language on both the native card link and the URL of the sheet.
  const language = lang && /^[a-z]{2}(-[a-z]{2,4})?$/i.test(lang) ? lang : undefined;
  const select = (product: Product) => {
    setSelected(product); setRecentIds(rememberRecentProduct(browserStorage(), product.id));
    if (!product.sourceUrl || pushedItem.current) return;
    window.history.pushState(window.history.state, '', productPath(product.id, language));
    pushedItem.current = true;
  };
  useEffect(() => {
    const back = () => { if (!pushedItem.current) return; pushedItem.current = false; setSelected(null); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const closeSelected = () => {
    setSelected(null);
    if (pushedItem.current) { pushedItem.current = false; window.history.back(); } else dropItemParam();
  };
  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  // The header's search icon led here (app/marketplace.tsx): the search field takes the focus once.
  useEffect(() => {
    let asked = false;
    try { asked = sessionStorage.getItem(focusSearchKey) === '1'; sessionStorage.removeItem(focusSearchKey); } catch { /* private mode */ }
    // Phones search in the header's field (lib/market/shell-search.ts); wider screens in the catalog's own.
    if (asked) document.getElementById(window.matchMedia('(max-width: 760px)').matches && mode === 'catalog' ? 'shell-search-input' : 'catalog-search-input')?.focus({ preventScroll: false });
  }, [mode]);
  // Pages rendered without a server query (or opened from history) take it from the address.
  useEffect(() => { if (!initial) queueMicrotask(() => setQueryState(readCatalogQuery(window.location.search))); }, [initial]);
  useEffect(() => {
    const next = window.location.pathname + catalogQueryString(query, new URLSearchParams(window.location.search)) + window.location.hash;
    if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(window.history.state, '', next);
  }, [query]);
  // Any change of filters, sort or page size starts again at page 1; only the pager keeps the page.
  const setQuery = (next: CatalogQuery) => setQueryState({ ...next, page: 1 });
  // Phones (≤ 760 px, 1.11.2026): the header's field is this page's search (app/marketplace.tsx HeaderSearch); the page
  // publishes its query and placeholder and takes what is typed, as its own field did (at most 80 characters, page 1).
  const [searchOwner] = useState(() => ({}));
  const setSearchText = useCallback((q: string) => setQueryState((prev) => ({ ...prev, q: q.slice(0, 80), page: 1 })), []);
  useEffect(() => () => publishCatalogSearch(searchOwner, null), [searchOwner]);
  const setPage = (page: number) => {
    setQueryState({ ...query, page });
    requestAnimationFrame(() => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      gridRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    });
  };
  // Page links keep the language address (`?lang=en`, the hreflang version); the server passes it so both renders agree.
  const pageHref = (page: number) => {
    const params = new URLSearchParams(catalogQueryString({ ...query, page }));
    if (language) params.set('lang', language);
    const path = store ? storePath(store.slug) : mode === 'favorites' ? '/favorites' : '/catalog';
    return params.size ? `${path}?${params}` : path;
  };

  const speed = ready ? catalogQuoteSpeed(state.cart) : catalogDeliverySpeed;
  const items = useMemo(() => catalogItems(catalogProducts, pricing, catalogProducts, speed), [catalogProducts, pricing, speed]);
  // `?item=<id>` (a product row of a store card) opens that product's sheet once the catalog is in; the sheet drops it on close.
  const itemOpened = useRef(false);
  useEffect(() => {
    if (itemOpened.current || !catalogReady) return;
    itemOpened.current = true;
    const id = itemParam(window.location.search);
    if (!id) return;
    const found = items.find((item) => item.product.id === id);
    // The address is the external system here: it is read once, after the catalog has arrived.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (found) setSelected(found.product); else dropItemParam();
  }, [catalogReady, items]);
  // A guest who tapped a heart and signed in comes back to that product saved: once, only a fresh note, only if not saved yet.
  const pendingChecked = useRef(false);
  useEffect(() => {
    if (pendingChecked.current || !ready || !catalogReady || !items.length) return;
    pendingChecked.current = true;
    const id = pendingFavoriteToSave(takePendingFavorite(browserStorage()), { now: Date.now(), catalogIds: new Set(items.map((item) => item.product.id)), favorites: state.favorites });
    if (id) void act({ type: 'favorite', id }).then((ok) => { if (ok) toast.success(copy.savedAfterLogin); });
  }, [ready, catalogReady, items, state.favorites, act, copy.savedAfterLogin]);

  const favorites = state.favorites;
  const storeSlug = store?.slug;
  // On a store's page the search is inside that store: «Товар в Nike», not «товар, бренд или магазин».
  const storeName = storeSlug ? storeBySlug(storeSlug)?.name : undefined;
  const headerPlaceholder = storeName ? cc.searchInStore(storeName) : undefined;
  useEffect(() => { if (mode === 'catalog') publishCatalogSearch(searchOwner, { q: query.q, placeholder: headerPlaceholder, set: setSearchText }); }, [mode, searchOwner, query.q, headerPlaceholder, setSearchText]);
  useEffect(() => {
    if (mode !== 'catalog' || !catalogReady || !query.q.trim()) return;
    const timer = window.setTimeout(() => recordShoppingSearch(query.q), 1600);
    return () => window.clearTimeout(timer);
  }, [mode, catalogReady, query.q]);
  const limitUsd = pricing.customsAllowanceUsd ?? courierAllowanceUsd;
  const allowance = ready ? catalogAllowance(state, pricing) : null;
  const dutyLimitUsd = allowance?.remainingUsd ?? limitUsd;
  // Keep the per-facet passes off renders that only open a product or update filter controls.
  const { pool, list, facets, chips, categories, suggest, options } = useMemo(() => {
    const pool = mode === 'favorites' ? items.filter((item) => favorites.includes(item.product.id)) : storeSlug ? items.filter((item) => storeSlugOfHost(item.store) === storeSlug) : items;
    const context = browseContext(dutyLimitUsd, collections, locale);
    const list = applyCatalogQuery(pool, query, context);
    return {
      pool, list, facets: catalogFacets(pool, query, context),
      chips: mode === 'catalog' && pool.length > 0 ? quickChips(pool, context) : [],
      categories: presentCategories(pool.map((item) => item.product.category)),
      // An empty "Saved" is not a dead end: the catalog's discounted products, ready to save.
      suggest: mode === 'favorites' && catalogReady && pool.length === 0 ? applyCatalogQuery(items, { ...emptyCatalogQuery, discount: 1 }, { ...context, collections: [] }).slice(0, 4) : [],
      options: list.length === 0 && pool.length > 0 ? relaxations(pool, query, context) : [],
    };
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  }, [mode, items, favorites, dutyLimitUsd, collections, locale, query, catalogReady, storeSlug]);
  const preview = useMemo(() => {
    if (!draftFilters || draftFilters === query) return null;
    const context = browseContext(dutyLimitUsd, collections, locale);
    return { facets: catalogFacets(pool, draftFilters, context), count: applyCatalogQuery(pool, draftFilters, context).length };
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  }, [draftFilters, query, pool, dutyLimitUsd, collections, locale]);
  const paged = paginate(list, query.page, query.per);
  // Phones add the next page under the grid ("Показать ещё 24"): `?page=3` there means the first three pages, so a
  // reload or a shared link shows the same products. Computers keep page numbers and the page size.
  const phone = side === 'bottom';
  const visible = phone ? list.slice(0, paged.end) : paged.items;
  // Keep the server cards and pager until the feed arrives. Full cards take their place by product id.
  const serverCards = !catalogReady ? firstPage?.items ?? null : null;
  const gridItems = serverCards ?? visible;
  const pager = catalogReady ? { ...paged, total: list.length } : firstPage?.range;
  // A phone opened at `?page=N` (a reload, a shared link) shows pages 1..N once it knows it is a phone: it scrolls once to
  // the first product of page N, so the reader lands where the address points, not at the top of the longer list. After
  // "Показать ещё" the focus moves to the first product added (the button it was on has moved below the new cards).
  const cardsRef = useRef<HTMLDivElement>(null);
  const landed = useRef(false), focusFrom = useRef<number | null>(null);
  useEffect(() => {
    const cards = cardsRef.current;
    if (!phone || !catalogReady || !cards) return;
    const at = focusFrom.current;
    if (at !== null) {
      focusFrom.current = null;
      cards.children[at]?.querySelector<HTMLElement>('.pcard-title > a')?.focus();
      return;
    }
    if (landed.current) return;
    landed.current = true;
    if (paged.page > 1 && window.scrollY < 8) cards.children[paged.start]?.scrollIntoView({ block: 'start' });
  }, [phone, catalogReady, paged.page, paged.start, visible.length]);
  const parcels = useMemo(() => ready ? cartParcelStores(state.cart).filter((store) => items.some((item) => item.store === store)) : [], [ready, state.cart, items]);
  // What each product of a store with a parcel in the cart adds to it: priced like the cart, so memoised per catalog and cart.
  const parcelExtras = useMemo(() => {
    const map = new Map<string, { store: string; extra: number } | null>();
    for (const item of items) if (parcels.includes(item.store)) map.set(item.product.id, parcelExtra(state.cart, item.product, item.usd, pricing));
    return map;
  }, [items, parcels, state.cart, pricing]);
  // A cart line made by the link order carries its own id (`<url>#<option>`): the source URL says it is this product.
  const inCart = (product: Product) => ready && state.cart.some((line) => sameCatalogProduct(line.product, product));
  const signalsOf = (item: CatalogItem) => signalsFor(item, { locale, pricing, parcel: parcelExtras.get(item.product.id) ?? null, inCart: inCart(item.product), member: Boolean(allowance), remainingUsd: allowance ? allowance.remainingUsd : null, dutyLimitUsd: limitUsd });
  const filterCount = activeFilterCount(query);
  const storesInCatalog = useMemo(() => new Set(items.map((item) => item.store)).size, [items]);
  // An empty "Saved" is not a dead end: the catalog's discounted products, ready to save.
  const chipsRow = useRowAtStart<HTMLDivElement>(chips.map((chip) => chip.id).join(' '));
  // Shown on the unfiltered catalog once two or more opened products are still in it; the one open now waits for the next visit.
  const recent = mode === 'catalog' && !store && catalogReady && filterCount === 0 && !query.q && query.page === 1 ? recentIds.filter((id) => id !== selected?.id).map((id) => items.find((item) => item.product.id === id)).filter((item): item is CatalogItem => Boolean(item)).slice(0, 8) : [];

  async function save(product: Product) {
    // Optimistic (lib/market/optimistic.ts): the heart changes at once and stays tappable; the request is queued.
    await act({ type: 'favorite', id: product.id });
  }
  async function retry() {
    if (retrying) return;
    setRetrying(true);
    try { await loadCatalog(true); } finally { setRetrying(false); }
  }

  // A store without catalog products is only its header (the server's count decides before the catalog is in): no empty grid.
  const storeEmpty = Boolean(store) && (catalogReady ? pool.length === 0 : store?.count === 0);
  // While the catalog loads, its search row and a block the size of the store row and the chips already stand in place,
  // so the grid does not jump down by ~240 px when they arrive (layout shift 0.13–0.35 on computers before, polish 1.11.2026).
  const controlsLoading = mode === 'catalog' && !catalogReady && !storeEmpty;
  const showControls = !storeEmpty && (controlsLoading || pool.length > 0 || filterCount > 0 || Boolean(query.q));
  // The phone's search row sticks to the top while the grid scrolls; once it does, it gets a hairline and a shadow.
  const stuckProbe = useRef<HTMLSpanElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const probe = stuckProbe.current;
    if (!probe || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    observer.observe(probe);
    return () => observer.disconnect();
  }, [showControls]);
  function jumpToSearch() {
    const field = document.getElementById('shell-search-input');
    if (!(field instanceof HTMLInputElement)) return;
    // Focus first, inside the tap, so iOS opens the keyboard; then the page goes up to the header.
    field.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  const dutyHint = allowance && allowance.remainingUsd < limitUsd ? cc.dutyMember(allowance.remainingUsd, allowance.name) : cc.dutyGuest(limitUsd);
  const panelProps = { cc, pool: pool.length, locale, dutyHint, categories };
  const previewCount = preview?.count ?? list.length;
  const resultTotal = catalogReady ? pool.length : firstPage?.range?.total;
  const resultsCount = resultTotal === undefined ? cc.loading
    : catalogReady && mode === 'catalog' && !store && pool.length && !filterCount && !query.q.trim() ? cc.stats(pool.length, storesInCatalog)
    : cc.found(catalogReady ? list.length : resultTotal, resultTotal);

  return <TooltipProvider delayDuration={300}><Sheet open={draftFilters !== null} onOpenChange={(open) => setDraftFilters(open ? query : null)}><div className={'catalog-page finds-page' + (store ? ' store-page' : '')} data-mode={store ? 'store' : mode}>
    {store ? store.head : <header className="catalog-head">
      <div><h1>{mode === 'favorites' ? copy.savedTitle : cc.title}</h1><p>{mode === 'favorites' ? copy.savedIntro : cc.intro}</p></div>
      {mode === 'catalog' && <div className="catalog-head-side">{catalogReady && ready && items.length > 0 && <Link className="catalog-saved" href="/favorites"><Heart size={16} aria-hidden="true" /><span className="catalog-saved-label">{copy.saved}</span><b>{state.favorites.filter((id) => items.some((item) => item.product.id === id)).length}</b></Link>}</div>}
    </header>}
    {catalogError && <div className="notice catalog-fallback-message" role="status"><span>{catalogError}</span><button type="button" className="text-button catalog-retry" disabled={retrying} onClick={() => void retry()}>{retrying ? (locale === 'ru' ? 'Обновляем…' : isUzbek(locale) ? uzText(locale, 'Yangilanmoqda…') : 'Refreshing…') : (locale === 'ru' ? 'Повторить' : isUzbek(locale) ? uzText(locale, 'Qayta urinish') : 'Retry')}</button></div>}
    {/* The duty-free allowance is not repeated over the catalog (owner, 2 November 2026): it lives in the profile (/account);
       the «Без пошлины» filter and the duty line of every bill stay. */}
    {showControls && <span ref={stuckProbe} className="catalog-sticky-probe" aria-hidden="true" />}
    {/* One row: search, "Фильтры (N)" (a sheet below 1024 px) and the sort. Sticky on phones (app/styles/catalog-pages.css):
       a sibling of the page's blocks, not inside the toolbar section, so it stays stuck over the whole grid. */}
    {showControls && <div className="catalog-sticky" data-stuck={stuck || undefined}>
        {/* Phones: the search is the header's field (it scrolls away); this button brings it back and focuses it. Hidden
           from 761 px, where the catalog's own field below is the search (app/shell.css). */}
        {mode === 'catalog' && <button type="button" className="catalog-search-jump" aria-label={cc.search} onClick={jumpToSearch}><Search size={20} aria-hidden="true" /></button>}
        <div className="catalog-search" role="search" aria-label={cc.search}>
          <label htmlFor="catalog-search-input"><Search size={20} aria-hidden="true" /><span className="sr-only">{cc.search}</span></label>
          <input ref={searchInput} id="catalog-search-input" type="search" value={query.q} maxLength={80} placeholder={storeName ? cc.searchInStore(storeName) : side === 'bottom' ? cc.searchPlaceholderShort : cc.searchPlaceholder} onChange={(event) => setQuery({ ...query, q: event.target.value })} />
          {query.q && <button type="button" className="icon-btn" aria-label={cc.clearSearch} onClick={() => { searchInput.current?.focus({ preventScroll: true }); setQuery({ ...query, q: '' }); }}><X size={18} aria-hidden="true" /></button>}
        </div>
        <SheetTrigger asChild><button type="button" className="catalog-facets-button" disabled={controlsLoading}><SlidersHorizontal size={18} aria-hidden="true" /><span>{cc.filters}</span>{filterCount > 0 && <b aria-label={String(filterCount)}>{filterCount}</b>}</button></SheetTrigger>
        <label className="catalog-sort" data-changed={query.sort !== 'best' || undefined}>
          <span className="sr-only">{cc.sort}</span><ArrowDownUp className="catalog-sort-icon" size={16} aria-hidden="true" />
          <select disabled={!catalogReady} value={query.sort} onChange={(event) => setQuery({ ...query, sort: event.target.value as CatalogSort })}>
            {(Object.keys(cc.sorts) as CatalogSort[]).map((sort) => <option key={sort} value={sort}>{cc.sorts[sort]}</option>)}
          </select>
          <ChevronDown className="catalog-sort-chevron" size={16} aria-hidden="true" />
        </label>
    </div>}
    {showControls && <section className="catalog-bar" aria-label={cc.filtersTitle}>
      {/* The stores as round logos: the «Магазин» filter in one tap (a store's own page is already one store). */}
      {controlsLoading && <div className={'catalog-bar-placeholder' + (store || firstPage?.singleStore ? ' quick-only' : '')} aria-hidden="true" />}
      {mode === 'catalog' && !store && !controlsLoading && <CatalogStoreRow stores={facets.stores} query={query} setQuery={setQuery} cc={cc} locale={locale} />}
      {/* One row of common filters: scrolls sideways on a phone, wraps on a wide screen. */}
      {chips.length > 0 && <div {...chipsRow} className="catalog-categories catalog-quick" role="group" aria-label={cc.quickLabel}>
        {chips.map((chip) => <QuickChipButton key={chip.id} chip={chip} query={query} setQuery={setQuery} cc={cc} collections={collections} locale={locale} />)}
      </div>}

    </section>}
    {!storeEmpty && <div className={'catalog-layout' + (showControls ? '' : ' catalog-layout-plain')}>
      {showControls && <aside className="catalog-sidebar" aria-label={cc.filtersTitle}>
        <div className="catalog-sidebar-head"><h2>{cc.filtersTitle}</h2>{filterCount > 0 && <button type="button" className="text-button" disabled={!catalogReady} onClick={() => setQuery(clearedQuery(query))}>{cc.reset}</button>}</div>
        <FilterPanel {...panelProps} query={query} setQuery={setQuery} facets={facets} />
      </aside>}
      <section ref={gridRef} className="catalog-results" aria-label={mode === 'favorites' ? copy.saved : cc.title}>
        {/* The cards' titles are h3: the grid gets the h2 between them and the page's h1. */}
        <h2 className="sr-only">{mode === 'favorites' ? copy.saved : cc.results}</h2>
        {showControls && <div className="catalog-results-summary">
          <p className="catalog-found" role="status">{resultsCount}</p>
          <ActiveFilters query={query} setQuery={setQuery} cc={cc} collections={collections} locale={locale} brands={facets.brands} />
        </div>}
        {recent.length >= 2 && <section className="catalog-recent" aria-labelledby="catalog-recent-title">
          <div className="favorites-suggest-head"><h2 id="catalog-recent-title">{cc.recentTitle}</h2><button type="button" className="text-button" onClick={() => { clearRecentProducts(browserStorage()); setRecentIds([]); }}>{cc.recentClear}</button></div>
          <div className="finds-grid finds-grid-compact catalog-recent-row" onPointerEnter={preloadProductSheet} onFocus={preloadProductSheet}>
            {recent.map((item) => <CatalogCard key={item.product.id} variant="compact" item={item} locale={locale} select={select}
              saved={state.favorites.includes(item.product.id)} canSave={ready} guestSave={status === 'guest'} saving={saving !== null} onSave={() => void save(item.product)} />)}
          </div>
        </section>}
        {!catalogReady && !serverCards ? <CatalogSkeleton label={cc.loading} /> : gridItems.length > 0 ? <div ref={cardsRef} className="finds-grid" onPointerEnter={preloadProductSheet} onFocus={preloadProductSheet}>
          {gridItems.map((item, index) => <CatalogCard key={item.product.id} item={item} locale={locale} lang={language} select={select}
            saved={state.favorites.includes(item.product.id)} canSave={ready} guestSave={status === 'guest'} saving={saving !== null} onSave={() => void save(item.product)}
            signals={serverCards ? [] : signalsOf(item)} inCart={!serverCards && inCart(item.product)}
            priority={(pager?.page ?? paged.page) === 1 && index < firstPageEager ? (index < firstPageHigh ? 'high' : 'eager') : undefined} />)}
        </div> : <EmptyResult mode={mode} empty={!pool.length} query={query} setQuery={setQuery} cc={cc} copy={copy} options={options} collections={collections} locale={locale} />}
        {suggest.length > 0 && <section className="favorites-suggest" aria-labelledby="favorites-suggest-title">
          <div className="favorites-suggest-head"><h2 id="favorites-suggest-title">{copy.suggestTitle}</h2><Link className="text-link" href="/catalog?sale=1">{copy.suggestAll}<ArrowRight size={16} aria-hidden="true" /></Link></div>
          <div className="finds-grid finds-grid-compact" onPointerEnter={preloadProductSheet} onFocus={preloadProductSheet}>
            {suggest.map((item) => <CatalogCard key={item.product.id} variant="compact" item={item} locale={locale} select={select}
              saved={state.favorites.includes(item.product.id)} canSave={ready} guestSave={status === 'guest'} saving={saving !== null} onSave={() => void save(item.product)} />)}
          </div>
        </section>}
        {pager && gridItems.length > 0 && (phone && catalogReady
          ? <CatalogMore shown={visible.length} total={list.length} per={query.per} href={pageHref(paged.page + 1)} onMore={() => { focusFrom.current = visible.length; setQueryState({ ...query, page: paged.page + 1 }); }} cc={cc} />
          : <CatalogPagination page={pager.page} pages={pager.pages} start={pager.start} end={pager.end} total={pager.total} per={query.per} href={pageHref} onPage={catalogReady ? setPage : undefined} onPer={catalogReady ? (per) => setQuery({ ...query, per }) : undefined} cc={cc} />)}
        {visible.length > 0 && <p className="finds-price-note">{copy.priceNote}</p>}
        {status === 'guest' && mode === 'catalog' && <p className="finds-signin"><Link href={'/login?return_to=' + encodeURIComponent(storeSlug ? storePath(storeSlug) : '/catalog')}><Heart size={16} />{copy.signin}</Link></p>}
        {mode === 'catalog' && !store && catalogReady && <section className="catalog-end">
          <div><h2>{cc.endTitle}</h2><p>{cc.endText(storeCount)}</p></div>
          <div><Link className="btn primary" href="/order-by-link"><Link2 size={18} aria-hidden="true" />{cc.endLink}</Link><Link className="btn secondary" href="/stores"><Store size={18} aria-hidden="true" />{cc.endStores}</Link></div>
        </section>}
      </section>
    </div>}
    {store?.foot}
    <SheetContent side={side} showCloseButton={false} className={'catalog-sheet catalog-sheet-' + side}>
      <header><SheetTitle>{cc.filtersTitle}</SheetTitle><SheetDescription className="sr-only">{cc.filterPreview}</SheetDescription><SheetClose asChild><button type="button" className="icon-btn" aria-label={cc.close}><X size={20} aria-hidden="true" /></button></SheetClose></header>
      <div className="catalog-sheet-scroll">{draftFilters && <FilterPanel {...panelProps} query={draftFilters} setQuery={setDraftFilters} facets={preview?.facets ?? facets} />}</div>
      <footer>
        {draftFilters && activeFilterCount(draftFilters) > 0 && <button type="button" className="btn secondary" onClick={() => setDraftFilters(clearedQuery(draftFilters))}>{cc.reset}</button>}
        <div className="catalog-sheet-action">
          {previewCount === 0 && <p role="status">{cc.show(0)}</p>}
          <SheetClose asChild><button type="button" className="btn primary" onClick={() => { if (draftFilters && draftFilters !== query) setQuery(draftFilters); }}>{previewCount ? cc.show(previewCount) : cc.applyFilters}</button></SheetClose>
        </div>
      </footer>
    </SheetContent>
    <LazyProductSheet product={selected} onClose={closeSelected} />
  </div></Sheet></TooltipProvider>;
}

function EmptyResult({ mode, empty, query, setQuery, cc, copy, options, collections, locale }: { mode: 'catalog' | 'favorites'; empty: boolean; query: CatalogQuery; setQuery: (query: CatalogQuery) => void; cc: Copy; copy: ReturnType<typeof dealCopy>; options: ReturnType<typeof relaxations>; collections: Collection[]; locale: Locale }) {
  if (mode === 'favorites' && empty) return <Panel title={copy.emptySaved} text={copy.emptySavedHint}><Link className="btn primary" href="/catalog">{copy.catalog}<ArrowRight size={18} /></Link></Panel>;
  // Nothing published yet (a fresh launch): no filters to relax, only the link order.
  if (mode === 'catalog' && empty) return <Panel title={cc.catalogEmptyTitle} text={cc.catalogEmptyHint}><Link className="btn primary" href="/order-by-link">{cc.endLink}<ArrowRight size={18} /></Link></Panel>;
  return <Panel title={cc.emptyTitle} text={cc.emptyHint}>
    {options.map(({ key, count }) => <button type="button" className="btn secondary" key={filterId(key)} onClick={() => setQuery(withoutFilter(query, key))}>{cc.without(filterLabel(key, query, cc, collections, locale), count)}</button>)}
    {activeFilterCount(query) + Number(Boolean(query.q.trim())) > 1 && <button type="button" className="btn secondary" onClick={() => setQuery({ ...clearedQuery(query), q: '' })}>{cc.resetAll}</button>}
    {mode === 'catalog' && <Link className="btn primary" href="/order-by-link">{cc.endLink}<ArrowRight size={18} /></Link>}
  </Panel>;
}

function Panel({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <div className="catalog-empty" role="status"><h2>{title}</h2><p>{text}</p><div>{children}</div></div>;
}
