'use client';

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { ArrowRight, ChevronDown, Link2, Search, X } from 'lucide-react';
import Link from '@/components/site-link';
import {PasteButton} from '@/components/paste-button';
import { useMarket } from '@/lib/market/store';
import { useRowAtStart } from '@/lib/market/row-start';
import { retryOriginal, sizedImage, sizedSrcSet } from '@/lib/market/image-size';
import { storesCopy } from '@/lib/market/stores-copy';
import { catalogItems, storeHost, type CatalogItem } from '@/lib/market/catalog-query';
import { brandAliases, normalizeSearch, wordMatches } from '@/lib/market/catalog-synonyms';
import { deliveryDaysFor, deliveryRegions, type DeliveryRegion } from '@/lib/market/site-content';
import { deliverySpeedCopy } from '@/lib/market/delivery-speed';
import { regionCountryCode, storeCountryTerms, storeGeo } from '@/lib/market/store-geo';
import {
  brandForHost, brandRegions, popularBrandKeys, storeBrands, storeCountryNames, storeFocusNames, storeFocusOrder, storeRegionOrder,
  type StoreBrand, type StoreCountry, type StoreFocus, type StoreRegion,
} from '@/lib/market/store-brands';
import type { Locale } from '@/lib/market/i18n';
import { Money } from './money';
import { CountryFlag } from './flags';
import { StoreLogo } from './store-logo';
import { goToLinkOrder } from './store-page';
import { storePath } from '@/lib/seo/routes';

type Copy = (typeof storesCopy)['ru'];
/** storeCountryTerms plus the short day ranges the directory prints ("5–9 раб. дн"). */
type CountryTerms = ReturnType<typeof storeCountryTerms> & { expressShort: string | null; standardShort: string | null };
type TermsByCountry = Record<StoreCountry, CountryTerms>;
/** The catalog products of one brand, priced; `items` sorted as the storefront shows them. */
type BrandCatalog = { count: number; hosts: Set<string>; items: CatalogItem[]; minTotal: number | null; stale: boolean };
/** The visitor's own link to a store: a parcel from it in the cart, or an earlier order. */
type PersonalMark = 'cart' | 'orders';
/** Popular brands first, then the bigger ones (more country storefronts), then by name. */
const byRank = (a: StoreBrand, b: StoreBrand) => {
  const pa = popularBrandKeys.indexOf(a.key), pb = popularBrandKeys.indexOf(b.key);
  if (pa !== pb) return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb);
  return b.storefronts.length - a.storefronts.length || a.name.localeCompare(b.name);
};

type CatalogByBrand = Map<string, BrandCatalog>;
const focusKeys = new Set<string>(storeFocusOrder);
const regionKeys = new Set<string>(storeRegionOrder);
const countryCodes = Object.keys(storeGeo) as StoreCountry[];
const countryKeys = new Set<string>(countryCodes);
const popular = popularBrandKeys.map((key) => storeBrands.find((brand) => brand.key === key)).filter((brand): brand is StoreBrand => !!brand);
/** A collapsed group shows this many stores: two rows on phones, two rows of five on wide screens (CSS hides the rest). */
const collapsedCount = 6;
/** The most tiles a closed shelf shows at any width (stores.css hides the rest: 6, 9, 8 or 10 by breakpoint). */
const collapsedMax = 10;
/** The storefront shelf appears once this many brands have products in the catalog. */
const showcaseMin = 3;
/** Collapsed, the shelf is two rows on wide screens: six cards at three per row (CSS shows eight at four per row; phones scroll them all). */
const showcaseCollapsed = 6;
/** Storefront order inside one brand: the operator's position, then current prices, then the bigger discount, then the cheaper total. */
const byShowcase = (a: CatalogItem, b: CatalogItem) =>
  (a.rank ?? Infinity) - (b.rank ?? Infinity) || Number(b.fresh) - Number(a.fresh) || b.discount - a.discount || (a.costs?.total ?? Infinity) - (b.costs?.total ?? Infinity);

/**
 * Store directory: brands with logos (country storefronts of one store grouped), delivery terms per country,
 * storefronts with catalog products, search and type / region / country filters kept in the address. Every store leads
 * to its own page, /stores/[slug] (redesign stage 8, 1 November 2026: it replaced the store card; an old `?brand=` link
 * is sent there).
 */
export function StoresDirectory() {
  const { state, pricing, catalogProducts, loadCatalog, sessionHint, ready } = useMarket();
  const locale = state.communication.language as Locale;
  const c = storesCopy[locale];
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<StoreFocus | ''>('');
  const [region, setRegion] = useState<StoreRegion | ''>('');
  const [country, setCountry] = useState<StoreCountry | ''>('');
  const [expanded, setExpanded] = useState<StoreFocus[]>([]);
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  // The address is written only after it has been read: the mount render must not wipe a deep link first.
  const hydrated = useRef(false);
  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  // Home store chips and shared links arrive as ?q=, ?focus=, ?region=, ?country= and ?brand=; read them after hydration.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    queueMicrotask(() => {
      setQuery((params.get('q') ?? '').slice(0, 80));
      const f = params.get('focus'), r = params.get('region'), k = params.get('country'), b = params.get('brand');
      if (f && focusKeys.has(f)) setFocus(f as StoreFocus);
      if (r && regionKeys.has(r)) setRegion(r as StoreRegion);
      if (k && countryKeys.has(k)) setCountry(k as StoreCountry);
      // The store card of `?brand=` is now the store's own page.
      const brand = b ? storeBrands.find((entry) => entry.key === b) : undefined;
      if (brand) { window.location.replace(storePath(brand.key)); return; }
      hydrated.current = true;
    });
  }, []);
  useEffect(() => {
    if (!hydrated.current) return;
    const params = new URLSearchParams(window.location.search);
    for (const [key, value] of [['q', query.trim()], ['focus', focus], ['region', region], ['country', country]] as const) { if (value) params.set(key, value); else params.delete(key); }
    const search = params.toString();
    const next = window.location.pathname + (search ? '?' + search : '') + window.location.hash;
    if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(window.history.state, '', next);
  }, [query, focus, region, country]);

  // Delivery terms per store country at the current tariff, with the short day ranges the tiles print.
  const terms = useMemo<TermsByCountry>(() => {
    const short = (region: DeliveryRegion, speed: 'express' | 'standard') => { const range = deliveryDaysFor(pricing, region, speed); return range ? c.daysShort(range[0], range[1]) : null; };
    const entries = countryCodes.map((code): [StoreCountry, CountryTerms] => {
      const base = storeCountryTerms(pricing, code, locale);
      return [code, { ...base, expressShort: base.region ? short(base.region, 'express') : null, standardShort: base.region ? short(base.region, 'standard') : null }];
    });
    return Object.fromEntries(entries) as TermsByCountry;
  }, [pricing, locale, c]);
  // Catalog products priced for the storefront, grouped by brand (the cheapest total gives "from N soum").
  const catalogByBrand = useMemo(() => {
    const map: CatalogByBrand = new Map();
    for (const item of catalogItems(catalogProducts, pricing)) {
      const brand = brandForHost(item.store);
      if (!brand) continue;
      const entry = map.get(brand.key) ?? { count: 0, hosts: new Set<string>(), items: [], minTotal: null, stale: false };
      entry.count++; entry.hosts.add(item.store); entry.items.push(item);
      if (item.costs) entry.minTotal = entry.minTotal === null ? item.costs.total : Math.min(entry.minTotal, item.costs.total);
      if (!item.fresh) entry.stale = true;
      map.set(brand.key, entry);
    }
    for (const entry of map.values()) entry.items.sort(byShowcase);
    return map;
  }, [catalogProducts, pricing]);
  // Storefronts: the brands with the most products first, then by name.
  const showcase = useMemo(() => storeBrands.filter((brand) => (catalogByBrand.get(brand.key)?.count ?? 0) > 0)
    .sort((a, b) => (catalogByBrand.get(b.key)?.count ?? 0) - (catalogByBrand.get(a.key)?.count ?? 0) || a.name.localeCompare(b.name)), [catalogByBrand]);
  const showcaseRow = useRowAtStart<HTMLUListElement>(showcase.map((brand) => brand.key).join(' '));
  // Stores from the cart and earlier orders, the latest first: the quickest way back to a store.
  const mine = useMemo(() => {
    const products = [...state.cart.map((item) => item.product), ...[...state.orders].sort((a, b) => b.createdAt - a.createdAt).map((order) => order.product)];
    const brands: StoreBrand[] = [];
    for (const product of products) {
      const brand = brandForHost(storeHost(product));
      if (brand && !brands.includes(brand)) brands.push(brand);
    }
    return brands.slice(0, 12);
  }, [state.cart, state.orders]);
  // A parcel in the cart outranks an earlier order as the mark next to a store's logo.
  const marks = useMemo(() => {
    const map = new Map<string, PersonalMark>();
    for (const order of state.orders) { const brand = brandForHost(storeHost(order.product)); if (brand) map.set(brand.key, 'orders'); }
    for (const item of state.cart) { const brand = brandForHost(storeHost(item.product)); if (brand) map.set(brand.key, 'cart'); }
    return map;
  }, [state.cart, state.orders]);
  // The six dispatch regions as country cards: terms and how many brands have a storefront there.
  const regionCards = deliveryRegions.map((entry) => {
    const code = regionCountryCode(entry.id);
    return { code, terms: terms[code], stores: storeBrands.filter((brand) => brand.storefronts.some((front) => front.country === code)).length };
  });

  // The same understanding as the catalog search: "ё" as "е", a Cyrillic query transliterated, and the Russian spellings of brands ("найк", "зара").
  // Typing stays quick on a phone (11.12.2026): the field shows each letter at once, and the 226 stores are filtered
  // and drawn from a deferred copy of the query, a render React drops when the next letter comes (it took 220-480 ms per
  // letter at a 4x slower CPU). Each store's searchable text is normalized once, not on every letter.
  const search = normalizeSearch(useDeferredValue(query));
  const searchTexts = useMemo(() => new Map(storeBrands.map((brand) => [brand.key, normalizeSearch([brand.name, brand.key, storeFocusNames[brand.focus][locale], ...brand.storefronts.flatMap((s) => [s.root, storeCountryNames[s.country][locale]])].join(' '))])), [locale]);
  const searched = useMemo(() => !search ? storeBrands : storeBrands.filter((brand) => {
    const text = searchTexts.get(brand.key) ?? '';
    return wordMatches(text, search) || brandAliases.some(([cyrillic, latin]) => cyrillic.startsWith(search) && text.includes(latin));
  }), [search, searchTexts]);
  const inRegion = (brand: StoreBrand) => !region || brandRegions(brand).has(region);
  const inCountry = (brand: StoreBrand) => !country || brand.storefronts.some((front) => front.country === country);
  // Kept between renders while the filters stay the same, so the store grids (memo) are not drawn again for nothing.
  const list = useMemo(() => searched.filter((brand) => (!focus || brand.focus === focus) && (!region || brandRegions(brand).has(region)) && (!country || brand.storefronts.some((front) => front.country === country))).sort((a, b) => a.name.localeCompare(b.name)), [searched, focus, region, country]);
  const groups = useMemo(() => storeFocusOrder.map((key) => [key, list.filter((brand) => brand.focus === key).sort(byRank)] as const), [list]);
  const focusCount = (key: StoreFocus) => searched.filter((brand) => brand.focus === key && inRegion(brand) && inCountry(brand)).length;
  const regionCount = (key: StoreRegion) => searched.filter((brand) => (!focus || brand.focus === focus) && brandRegions(brand).has(key) && inCountry(brand)).length;
  const grouped = !search && !focus;
  const speed = deliverySpeedCopy[locale];
  const gridProps = { locale, c, catalog: catalogByBrand, marks, terms };

  return <div className="stores-page">
    <header className="stores-hero">
      <div className="stores-hero-main">
        <h1>{c.title(storeBrands.length)}</h1>
        <p className="stores-intro">{c.intro}</p>
        <label className="stores-search"><Search size={20} aria-hidden="true" /><span className="sr-only">{c.search}</span><input ref={searchField} type="search" aria-label={c.search} value={query} maxLength={80} placeholder={c.search} onChange={(event) => setQuery(event.target.value)} />{query && <button type="button" className="icon-btn" aria-label={c.clear} onClick={() => { setQuery(''); searchField.current?.focus(); }}><X size={18} /></button>}</label>
        {query.trim() && <a className="stores-search-results" href="#stores-browse-title">{c.directory} · {c.count(list.length)}<ArrowRight size={16} aria-hidden="true" /></a>}
        <StoresLinkForm c={c} field={field} />
        <details className="stores-howto">
          <summary>{c.howtoTitle}<ChevronDown size={18} aria-hidden="true" /></summary>
          <ul>{c.howto.map(([device, hint]) => <li key={device}><b>{device}</b><span>{hint}</span></li>)}</ul>
        </details>
      </div>
      <div className="stores-hero-aside">
        <div className="stores-regions-cards" role="group" aria-label={c.regionsTitle}>
          {regionCards.map(({ code, terms: t, stores }) => <button type="button" key={code} className="stores-region-card" aria-pressed={country === code} onClick={() => setCountry(country === code ? '' : code)}>
            {/* A name over ten letters ("Великобритания") is set a step smaller and may wrap, never ending in an ellipsis. */}
            <span className="stores-region-head"><CountryFlag code={code} /><b data-long={(c.countryShort[code] ?? storeCountryNames[code][locale]).length > 10 || undefined}>{c.countryShort[code] ?? storeCountryNames[code][locale]}</b><span>{c.count(stores)}</span></span>
            <span className="stores-region-line"><span>{speed.short.express} {t.expressShort ?? c.pendingTerms}</span>{t.expressPerKg && <b>{t.expressPerKg}</b>}</span>
            <span className="stores-region-line"><span>{speed.short.standard} {t.standardShort ?? c.pendingTerms}</span>{t.standardPerKg && <b>{t.standardPerKg}</b>}</span>
          </button>)}
        </div>
        <p className="stores-terms-note">{c.termsNote}</p>
      </div>
    </header>

    {/* A signed-in visitor gets the shelf's outline while the account loads, so the storefronts below do not jump
        down when "your stores" arrive (mobile CLS, 26 October 2026). */}
    {(mine.length > 0 || (sessionHint && !ready)) && <section className={"stores-shelf stores-mine" + (ready ? "" : " is-loading")} aria-labelledby="stores-mine-title" aria-busy={!ready || undefined}>
      <h2 id="stores-mine-title">{c.mine}</h2>
      <ul>{ready ? mine.map((brand) => <li key={brand.key}><Link href={storePath(brand.key)}><StoreLogo brand={brand} size={44} loading="eager" /><span>{brand.name}</span></Link></li>)
        : [0, 1, 2, 3].map((key) => <li key={key} aria-hidden="true"><span className="stores-mine-placeholder" /></li>)}</ul>
    </section>}

    {showcase.length >= showcaseMin && <section className={'stores-showcase' + (showcaseOpen ? ' open' : '') + (showcase.length <= 8 ? ' le8' : '')} aria-labelledby="stores-showcase-title">
      <h2 id="stores-showcase-title">{c.showcase}</h2>
      <ul {...showcaseRow} className="stores-showcase-list" id="stores-showcase-list">{showcase.map((brand) => {
        const entry = catalogByBrand.get(brand.key);
        if (!entry) return null;
        const main = brand.storefronts[0], t = terms[main.country], photos = entry.items.slice(0, 3);
        return <li key={brand.key}><article className="store-showcase-card" aria-labelledby={'stores-showcase-' + brand.key}>
          {/* The name and the main button below both lead to the store's own page (its products and terms). */}
          <header>
            <Link className="store-showcase-open" href={storePath(brand.key)}>
              <StoreLogo brand={brand} size={36} />
              <span className="store-showcase-name"><b id={'stores-showcase-' + brand.key}>{brand.name}</b><small><CountryFlag code={main.country} /><span>{storeCountryNames[main.country][locale]}</span></small></span>
            </Link>
            <span>{c.products(entry.count)}</span>
          </header>
          {/* As many slots as photos (up to three): one photo fills the stage; the logo stands in only for one that fails to load. */}
          <div className="store-showcase-photos" data-count={photos.length} aria-hidden="true">{photos.map((item) => <ShowcasePhoto key={item.product.id} src={item.product.image} brand={brand} count={photos.length} />)}</div>
          <p className="store-showcase-total">
            {/* One span per line: the paragraph is a grid, and bare text runs would become rows of their own. */}
            <span>{entry.minTotal !== null ? <>{c.fromTotal} <Money value={entry.minTotal} locale={locale} />{c.withDelivery}</> : c.pendingTerms}</span>
            {entry.stale && entry.minTotal !== null && <small>{c.lastPrices}</small>}
          </p>
          <p className="store-showcase-terms">{t.region ? `${t.expressShort ?? c.pendingTerms} · ${t.expressPerKg}` : c.pendingTerms}</p>
          <Link className="btn secondary" href={storePath(brand.key)}>{c.viewProducts(entry.count)}<ArrowRight size={16} aria-hidden="true" /></Link>
        </article></li>;
      })}</ul>
      {/* Wide screens fold the shelf to two rows (le8: everything fits at four per row); phones scroll the whole row, so CSS hides the button there. */}
      {showcase.length > showcaseCollapsed && <button type="button" className="stores-more" aria-expanded={showcaseOpen} aria-controls="stores-showcase-list" onClick={() => setShowcaseOpen(!showcaseOpen)}>
        {showcaseOpen ? c.showLess : c.showAll(showcase.length)}<ChevronDown size={18} aria-hidden="true" />
      </button>}
    </section>}

    <section className="stores-shelf stores-popular" aria-labelledby="stores-popular-title">
      <h2 id="stores-popular-title">{c.popular}</h2>
      <ul>{popular.map((brand) => <li key={brand.key}><Link href={storePath(brand.key)}><StoreLogo brand={brand} size={44} loading="eager" /><span>{brand.name}</span></Link></li>)}</ul>
    </section>

    <section className="stores-browse" aria-labelledby="stores-browse-title">
      <div className="stores-browse-head"><h2 id="stores-browse-title">{c.directory}</h2><span role="status">{c.count(list.length)}</span></div>
      <div className="stores-chips" role="group" aria-label={c.directory}>
        <button type="button" aria-pressed={!focus} onClick={() => setFocus('')}>{c.all}<span>{searched.filter((brand) => inRegion(brand) && inCountry(brand)).length}</span></button>
        {storeFocusOrder.map((key) => <button type="button" key={key} aria-pressed={focus === key} onClick={() => setFocus(focus === key ? '' : key)}>{storeFocusNames[key][locale]}<span>{focusCount(key)}</span></button>)}
      </div>
      <div className="stores-chips stores-regions" role="group" aria-label={c.regionLabel}>
        <button type="button" aria-pressed={!region} onClick={() => setRegion('')}>{c.regionLabel}: {c.all.toLocaleLowerCase()}</button>
        {storeRegionOrder.map((key) => <button type="button" key={key} aria-pressed={region === key} onClick={() => setRegion(region === key ? '' : key)}>{c.regions[key]}<span>{regionCount(key)}</span></button>)}
        {country && <button type="button" className="stores-country-chip" aria-pressed="true" onClick={() => setCountry('')}><CountryFlag code={country} />{storeCountryNames[country][locale]}<X size={14} aria-hidden="true" /><span className="sr-only">{c.clear}</span></button>}
      </div>
      {!list.length ? <div className="stores-empty" role="status"><p>{c.noResults}</p><button type="button" className="btn primary" onClick={() => { setQuery(''); setFocus(''); setRegion(''); setCountry(''); field.current?.focus(); }}><Link2 size={18} aria-hidden="true" />{c.pasteLabel}</button></div>
        : grouped ? groups.map(([key, items]) => {
          // Without a search or a type filter each type is a short shelf, popular stores first, opened on demand.
          const isOpen = expanded.includes(key);
          // le8/le9/le10: everything fits in the collapsed rows of that breakpoint, so no "show all" there.
          const fits = [8, 9, 10].filter((limit) => items.length <= limit).map((limit) => ' le' + limit).join('');
          return items.length ? <section className={'stores-group' + (isOpen ? ' open' : '') + fits} key={key} aria-labelledby={'stores-' + key}>
            <div className="stores-group-head"><h3 id={'stores-' + key}>{storeFocusNames[key][locale]}</h3><span>{items.length}</span></div>
            <StoreGrid items={items} {...gridProps} drawnUpTo={isOpen ? undefined : collapsedMax} />
            {items.length > collapsedCount && <button type="button" className="stores-more" aria-expanded={isOpen} aria-controls={'stores-grid-' + key} onClick={() => setExpanded(isOpen ? expanded.filter((value) => value !== key) : [...expanded, key])}>
              {isOpen ? c.showLess : c.showAll(items.length)}<ChevronDown size={18} aria-hidden="true" />
            </button>}
          </section> : null;
        })
        : <StoreGrid items={list} {...gridProps} />}
      {list.length > 0 && <p className="stores-terms-note">{c.termsNote}</p>}
      <div className="stores-missing">
        <div><h3>{c.missingTitle}</h3><p>{c.missingText}</p></div>
        <button type="button" className="btn secondary" onClick={() => { field.current?.scrollIntoView({ block: 'center' }); field.current?.focus(); }}><Link2 size={18} aria-hidden="true" />{c.missingAction}</button>
      </div>
      <p className="stores-note">{c.note}</p>
    </section>
  </div>;
}

/**
 * `drawnUpTo`: tiles past it sit hidden in a closed shelf, so they keep their name and country (the page lists every
 * store) but skip the logo and flag — their SVG made up most of the page's ~9000 elements. Opening the shelf draws them.
 */
const StoreGrid = memo(function StoreGrid({ items, locale, c, catalog, marks, terms, drawnUpTo = Infinity }: { items: readonly StoreBrand[]; locale: Locale; c: Copy; catalog: CatalogByBrand; marks: Map<string, PersonalMark>; terms: TermsByCountry; drawnUpTo?: number }) {
  return <ul className="stores-grid" id={items[0] ? 'stores-grid-' + items[0].focus : undefined}>{items.map((brand, index) => {
    const drawn = index < drawnUpTo;
    const main = brand.storefronts[0], t = terms[main.country], mark = marks.get(brand.key);
    const countries = new Set(brand.storefronts.map((s) => s.country)).size, inCatalog = catalog.get(brand.key)?.count ?? 0;
    return <li key={brand.key}><Link className="store-tile" href={storePath(brand.key)}>
      <span className="store-tile-logo">{drawn ? <StoreLogo brand={brand} size={36} /> : <span className="store-logo" style={{ width: 36, height: 36 }} aria-hidden="true" />}{mark && <i className="store-tile-mark" title={mark === 'cart' ? c.inCartMark : c.youOrdered}><span className="sr-only">{mark === 'cart' ? c.inCartMark : c.youOrdered}</span></i>}</span>
      <span className="store-tile-text">
        <span className="store-tile-row"><b>{brand.name}</b>{inCatalog > 0 && <em className="store-tile-count">{c.products(inCatalog)}</em>}</span>
        <small className="store-tile-geo">
          {drawn && <CountryFlag code={main.country} />}<span>{storeCountryNames[main.country][locale]}</span>
          {t.region ? <><span>{t.expressShort ?? c.pendingTerms}</span>{t.expressPerKg && <span className="store-tile-rate">{t.expressPerKg}</span>}</> : <span>{c.pendingTerms}</span>}
          {countries > 1 && <span className="store-tile-more">{c.moreCountries(countries - 1)}</span>}
        </small>
      </span>
    </Link></li>;
  })}</ul>;
});

/** The `sizes` of a showcase photo: its share of the ~300 px stage (one, two or three photos side by side). */
function showcaseSizes(count: number): string {
  return Math.round(300 / Math.min(3, Math.max(1, count))) + 'px';
}

/** A product photo on the storefront card; the store's logo stands in when the photo fails to load. */
function ShowcasePhoto({ src, brand, count }: { src: string; brand: StoreBrand; count: number }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="store-showcase-photo"><StoreLogo brand={brand} size={40} /></span>;
  // Store images load straight from the store, asked smaller where its image server allows (lib/market/image-size.ts).
  // The srcset (14.10.2026) lets a ~100 px cell take the 250 or 333 px copy; a wide cell or a DPR 3 phone still gets 500 px.
  // The stage is at most ~300 px wide (1920 px screen) and split between the photos, so `sizes` is that share. Not
  // sizes="auto": Chrome then gives the image `contain: size`, a style the page did not have before.
  // eslint-disable-next-line @next/next/no-img-element
  return <span className="store-showcase-photo"><img src={sizedImage(src, 500)} srcSet={sizedSrcSet(src, 500)} sizes={showcaseSizes(count)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(event) => { if (!retryOriginal(event.currentTarget, src)) setFailed(true); }} /></span>;
}

function StoresLinkForm({ c, field }: { c: Copy; field: RefObject<HTMLInputElement | null> }) {
  const {state} = useMarket();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  function go(value: string) {
    try { goToLinkOrder(value); }
    catch { setError(c.invalidLink); field.current?.focus(); }
  }
  function submit(event: FormEvent) { event.preventDefault(); go(url); }
  return <form className="stores-link" onSubmit={submit} noValidate>
    <label className="sr-only" htmlFor="stores-link-url">{c.pasteLabel}</label>
    <span className="stores-link-field"><Link2 size={20} aria-hidden="true" /><input ref={field} id="stores-link-url" type="url" inputMode="url" autoComplete="off" spellCheck={false} enterKeyHint="go" value={url} placeholder={c.pastePlaceholder} aria-invalid={!!error} aria-describedby={error ? 'stores-link-error' : undefined} onChange={(event) => { setUrl(event.target.value); setError(''); }} />
      <PasteButton targetId="stores-link-url" locale={state.communication.language} onPaste={text => { setUrl(text); setError(''); }}/></span>
    <button type="submit" className="btn primary">{c.calculate}<ArrowRight size={18} aria-hidden="true" /></button>
    {error && <p id="stores-link-error" className="stores-link-error" role="alert">{error}</p>}
  </form>;
}
