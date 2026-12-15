'use client';

import { popHeart } from '@/lib/market/heart-pop';
import { useId, type MouseEvent } from 'react';
import { BadgeCheck, Check, Flame, Heart, Plus, ShoppingBag } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { tariff, type DeliverySpeed, type Product } from '@/lib/market/domain';
import { catalogCosts, catalogDeliverySpeed } from '@/lib/market/deals';
import { officialBadgeLabel, officialListing, officialStoreBrand, officialStoreText } from '@/lib/market/official-stores';
import { dealCopy } from '@/lib/market/deal-copy';
import { catalogCopy, shortDate } from '@/lib/market/catalog-copy';
import { InfoTip } from '@/components/info-tip';
import { catalogPriceSpread, storeLabel, type CatalogItem } from '@/lib/market/catalog-query';
import type { Signal } from '@/lib/market/catalog-signals';
import { formatPriceUsd, formatSum } from '@/lib/market/format';
import { browserStorage, productPath, rememberPendingFavorite } from '@/lib/market/catalog-links';
import { loginPath } from '@/lib/auth/return-to';
import type { Locale } from '@/lib/market/i18n';
import { brandForHost } from '@/lib/market/store-brands';
import { displayBrand, kindLabel, nameWithoutBrand, productTitle, upperFirst } from '@/lib/market/product-name';
import { useMarket } from '@/lib/market/store';
import { preloadCatalogProduct } from '@/lib/market/catalog-product-client';
import { ProductImage } from './market-ui';
import { Swatch } from './catalog-swatch';
import { Money } from './money';
import { StoreBadge, StoreLogo } from './store-logo';
import {uzText} from '@/lib/market/uz-cyrl';
import {isUzbek} from '@/lib/market/i18n';

type Costs = NonNullable<CatalogItem['costs']>;

/** `text` with its `strong` part (the parcel saving's sum) in bold. */
function boldPart(text: string, strong?: string) {
  const at = strong ? text.indexOf(strong) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<b>{strong}</b>{text.slice(at + strong!.length)}</>;
}
export function catalogFormatter(locale: Locale) {
  const numberLocale = locale === 'ru' ? 'ru-RU' : isUzbek(locale) ? uzText(locale, 'uz-UZ') : 'en-US';
  // Dollars are written as on the rest of the site ("$69", "$6,79"); other store currencies keep Intl's form.
  const fmt = (value: number, currency = 'UZS') => currency === 'UZS'
    ? formatSum(value, locale)
    : currency === 'USD'
      ? formatPriceUsd(value, locale)
      : new Intl.NumberFormat(numberLocale, { style: 'currency', currency, minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value);
  return { fmt, numberLocale };
}

export type CatalogCardProps = {
  item: CatalogItem; locale: Locale; select: (product: Product) => void;
  /** Language to carry when opening the product link without JavaScript or in a new tab. */
  lang?: string;
  saved: boolean; canSave: boolean; saving: boolean; onSave: () => void;
  /** Chips from `signalsFor` (at most two, at most one coloured); none on the home teaser. */
  signals?: Signal[];
  /** The same product (id and source URL) is already in the cart: the button opens the cart instead. */
  inCart?: boolean;
  /** International delivery speed the total is quoted at: the cart's speed when it has lines, standard otherwise. */
  speed?: DeliverySpeed;
  /** `compact`: photo, one-line name and the price pair; the whole card opens the product sheet (home teaser, shelves). */
  variant?: 'full' | 'compact';
  /** A guest sees the heart too: it leads to sign-in and the tapped product is saved on return. */
  guestSave?: boolean;
  /** The first cards of the catalog: the photo loads at once ('eager'), the first row asked first ('high'). */
  priority?: 'high' | 'eager';
  /** `sizes` of a priority photo in a compact card (the home rail: homeRailPhotoSizes); a lazy one picks by its box. */
  photoSizes?: string;
};

/**
 * One catalog product. The whole card opens the product sheet (an unconfirmed price too: the sheet says so and the
 * order flow fetches the price again); "В корзину" on a computer and the round "+" on a phone go to the variant choice.
 */
export function CatalogCard({ item, locale, lang, select, saved, canSave, saving, onSave, signals = [], inCart = false, speed = catalogDeliverySpeed, variant = 'full', guestSave = false, priority, photoSizes }: CatalogCardProps) {
  const { product, referenceUsd, discount } = item;
  const { pricing } = useMarket();
  const copy = dealCopy(locale), cc = catalogCopy[locale];
  const { fmt } = catalogFormatter(locale);
  // "men"/"women" leave the shown title; the card says it as a small label (owner, 2 November 2026). The title is
  // recased for display: "adidas ADIDAS CRAZY LITE AOP TANK Top" reads "adidas Crazy Lite AOP Tank Top" (3 November).
  const name = productTitle(product.name, product.brand);
  // What the item is and for whom in the shopper's language («Носки для мужчин», 15.12.2026): the titles are the stores' English.
  const department = (() => { const text = kindLabel(product, locale === 'ru' || locale === 'en' ? locale : 'uz'); return locale === 'oz' ? uzText(locale, text) : text; })();
  const needsPrice = product.priceNeedsConfirmation === true;
  const hasRecordedPrice = needsPrice && product.sourcePrice !== undefined && Boolean(product.sourceCurrency);
  const category = cc.categories[product.category] ?? product.category;
  const costs = costsAt(item, speed, pricing);
  const priceRange=catalogPriceSpread(product);
  const from=locale==='ru'?'от ':locale==='en'?'from ':'';
  const storePriceText = needsPrice ? (hasRecordedPrice ? fmt(product.sourcePrice!, product.sourceCurrency!) : cc.checkPrice) : (priceRange?from:'')+fmt(item.usd ?? product.usd, 'USD')+(priceRange&&locale!=='ru'&&locale!=='en'?uzText(locale,' dan'):'');
  const open = (event: MouseEvent<HTMLElement>) => {
    event.currentTarget.focus({ preventScroll: true });
    select(product);
  };
  // The sheet asks for the full product (options, photos) when it opens; a press on the card starts that a moment earlier.
  const preload = () => preloadCatalogProduct(product);
  // "+" and "В корзину" open the product page (colour, size and the sum are chosen there, redesign stage 5): the sheet
  // over the catalog, or the page itself where the link is opened in a new tab or without scripts.
  const productHref = productPath(product.id, lang);
  const openFromLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(event);
  };
  // The brand's own eBay store reads as such, not as "eBay" (owner, 30 October 2026); the eBay mark stays beside it.
  const official = officialStoreBrand({ ...product, store: item.store });
  const officialText = official ? officialStoreText(official, locale) : undefined;
  // Short ("✓ adidas") so a long title is not squeezed; the full "official store on eBay" is the tooltip and the spoken text.
  const storeName = officialText
    ? <Tooltip><TooltipTrigger asChild><span className="find-official" tabIndex={0}><BadgeCheck size={14} aria-hidden="true" /><span aria-hidden="true">{official}</span><span className="sr-only">{officialText.full}</span></span></TooltipTrigger><TooltipContent>{officialText.full}</TooltipContent></Tooltip>
    : storeLabel(item.store, locale) || product.brand || category;
  const priceId = useId(), usdId = useId();
  // The store on the photo, one plate on every card; the verified mark only for the brand's own store (owner, 2 November 2026).
  const storeBrand = brandForHost(item.store);
  // The brand's official store on a marketplace shows the brand's plate (adidas, not eBay) with the check; "on eBay" is
  // said on the product page (owner, 2 November 2026).
  const plateBrand = (official ? brandForHost(official) : undefined) ?? storeBrand;
  const officialMark = officialListing({ ...product, store: item.store }, storeBrand);
  const officialLabel = officialBadgeLabel(locale);
  const storeText = officialText?.full ?? storeLabel(item.store, locale);
  const storeBadge = plateBrand ? <span className="pcard-store" title={officialMark ? `${storeText} · ${officialLabel}` : storeText}><StoreBadge brand={plateBrand} size={30} official={Boolean(officialMark)} officialLabel={officialLabel} /><span className="sr-only">{cc.storeOf(storeText)}{officialMark ? `. ${officialLabel}` : ''}</span></span> : null;
  // The new card draws its own heart (pcard-save); the compact card keeps the older one.
  const saveClass = variant === 'compact' ? 'find-save' : 'pcard-save';
  const save = canSave ? <Tooltip><TooltipTrigger asChild><button type="button" disabled={saving} className={saveClass + ' ' + (saved ? 'saved' : '')} aria-pressed={saved} aria-label={(saved ? copy.remove : copy.save) + ': ' + name} onClick={(event) => { popHeart(event.currentTarget, !saved); onSave(); }}><Heart size={18} strokeWidth={2} aria-hidden="true" /></button></TooltipTrigger><TooltipContent>{saving ? copy.savingState : saved ? copy.remove : copy.save}</TooltipContent></Tooltip>
    // The address is read on the tap, not while rendering (the card renders on the server too): back to these filters.
    : guestSave ? <Tooltip><TooltipTrigger asChild><a className={saveClass} href={loginPath('/catalog')} rel="nofollow" aria-label={copy.signinToSave + ': ' + name} onClick={(event) => { rememberPendingFavorite(browserStorage(), product.id, Date.now()); event.currentTarget.href = loginPath(window.location.pathname + window.location.search); }}><Heart size={18} strokeWidth={2} aria-hidden="true" /></a></TooltipTrigger><TooltipContent>{copy.signinToSave}</TooltipContent></Tooltip>
    : null;
  // The store discount shows on a dated price too, when that price is the recorded USD one (owner, 12 October 2026).
  const showDiscount = discount > 0 && (!needsPrice || (hasRecordedPrice && product.sourceCurrency === 'USD'));

  if (variant === 'compact') {
    // The whole card is one button (phrasing content only, so spans), with the heart beside it, not inside.
    return <article className="find-card find-card-compact" data-saved={saved || undefined} onPointerDown={preload}>
      <button type="button" className="find-compact" onClick={open} aria-label={cc.open(name)} aria-describedby={costs ? priceId : undefined}>
        <span className="find-visual"><span className="find-photo"><ProductImage product={product} decorative locale={locale} priority={priority} sizes={photoSizes} /></span>{storeBadge}</span>
        <span className="find-content">
          {/* Plain text here: a focusable tooltip trigger inside the card's button would be nested interactive content. */}
          <span className="find-meta"><span className="find-store">{officialText ? <span className="find-official"><BadgeCheck size={14} aria-hidden="true" />{official}</span> : storeName}</span>{item.topDeal && <span className="card-chip card-chip-top"><Flame size={12} aria-hidden="true" />{copy.topDeal}</span>}</span>
          <b className="find-compact-title">{name}</b>
          <span className="find-compact-price" id={priceId}>{costs ? <><span className="find-compact-store">{storePriceText}{showDiscount && <>{' '}<em className="card-chip card-chip-off">−{discount}&#x202F;%</em></>}</span><span className="find-compact-arrow" aria-hidden="true"> → </span>{needsPrice && <span className="find-compact-approx" aria-hidden="true">≈ </span>}<Money value={costs.total} locale={locale} /></> : <span className="find-compact-store">{storePriceText}</span>}</span>
        </span>
      </button>
      {save}
    </article>;
  }

  const confirmedAt = product.confirmedAt;
  // The price keeps its date when it is older than the card looks: a stale snapshot, or stock the operator
  // confirmed without the store re-reading the price.
  const priceDated = item.checkedAt > 0 && (needsPrice ? hasRecordedPrice : confirmedAt !== undefined && item.checkedAt < confirmedAt);
  // Direction A (1 November 2026): the brand on its own grey line, the title without it, one big sum in soum. No brand
  // reads as the category, and so does a marketplace recorded as the brand ("Amazon" over a Sony headset): the store is
  // the mark on the photo. A single-brand store keeps its name (nike.com: "Nike").
  const brandName = official ?? (displayBrand(product.brand, storeLabel(item.store, locale), storeBrand?.focus === 'marketplace' ? storeBrand.name : undefined) || category);
  const title = upperFirst(nameWithoutBrand(nameWithoutBrand(name, official ?? product.brand), brandName));
  // Only the shared-parcel note stays on the card (neutral): the allowance lives in the banner above the grid, the
  // size count on the colour line, an unconfirmed price in the "≈" and its date.
  const parcel = signals.find((signal) => signal.kind === 'parcel');
  return <article className="pcard" data-stale={needsPrice || undefined} data-saved={saved || undefined} onPointerDown={preload}>
    <div className="pcard-visual">
      <span className="pcard-photo"><ProductImage product={product} decorative locale={locale} dims priority={priority} sizes={cardSizes} /></span>
      {storeBadge}
      {save}
      {/* Phones: no button row; the round "+" does what "В корзину" does on a computer (the variant choice). */}
      {inCart
        ? <a className="pcard-plus" data-in-cart="" href="/cart" aria-label={cc.inCart + ': ' + name}><Check size={18} strokeWidth={2.5} aria-hidden="true" /></a>
        : <a className="pcard-plus" href={productHref} onClick={openFromLink} aria-label={cc.choose(name)}><Plus size={20} strokeWidth={2.5} aria-hidden="true" /></a>}
    </div>
    <div className="pcard-body">
      <p className="pcard-brand"><span>{brandName}{department && <span className="pcard-dept"> · {department}</span>}</span></p>
      {/* The title link covers the whole card (::after), so a tap anywhere opens the product; the heart, "+", the store
         mark and "В корзину" sit above it. A link to /catalog/p/<id> (owner, 2 November 2026: crawlers follow the name),
         opened as the sheet over the catalog like the other two. */}
      <h3 className="pcard-title"><a href={productHref} onClick={openFromLink} aria-label={cc.open(name)} aria-describedby={priceId + ' ' + usdId}>{title}</a></h3>
      {costs
        ? <p className="pcard-sum" id={priceId}><strong>{needsPrice && <><span aria-hidden="true">≈&#x202F;</span><span className="sr-only">{cc.about} </span></>}<Money value={costs.total} locale={locale} /></strong> <span>{cc.toTashkent}</span></p>
        : <p className="pcard-sum pcard-sum-pending" id={priceId}>{cc.afterCheck}</p>}
      <p className="pcard-usd" id={usdId}>
        {/* Spaces between the parts: the line is also the title's spoken description ("$8, base price $27, as of 13 Sep"). */}
        <span>{storePriceText}</span>
        {showDiscount && <>{' '}<del title={copy.referenceLabel}><span className="sr-only">{copy.referenceLabel}: </span>{fmt(referenceUsd!, 'USD')}</del>{!item.topDeal && <>{' '}<em className="card-chip card-chip-off" title={copy.compareHint}>−{discount}&#x202F;%</em></>}</>}
        {priceDated && <>{' '}<small>{cc.priceOn(shortDate(item.checkedAt, locale))}</small></>}
      </p>
      {item.topDeal && <p className="pcard-deal">
        <span className="card-chip card-chip-top"><Flame size={12} aria-hidden="true" />{copy.topDeal}</span>
        {showDiscount && <em className="card-chip card-chip-off" title={copy.compareHint}>−{discount}&#x202F;%</em>}
      </p>}
      <Variants item={item} locale={locale} />
      {/* Short chip, the explanation behind «?» (owner, 2 November 2026: the long sentence on every card read as noise). */}
      {/* The «?» comes first: it floats at the right of the first line and the text flows round it (catalog-pages.css). */}
      {parcel && <p className="pcard-note">{parcel.hint && <InfoTip locale={locale}>{parcel.hint}</InfoTip>}<span>{boldPart(parcel.text, parcel.strong)}</span></p>}
      <div className="pcard-buy">
        {inCart
          ? <a className="btn secondary" href="/cart"><Check size={18} aria-hidden="true" />{cc.inCart}</a>
          : <a className="btn primary" href={productHref} onClick={openFromLink}><ShoppingBag size={18} aria-hidden="true" />{cc.addToCart}</a>}
      </div>
    </div>
  </article>;
}

/** Approximate photo width across the catalog's results and filter layouts. */
const cardSizes = '(min-width: 1560px) 25vw, (min-width: 1240px) 24vw, (min-width: 761px) 33vw, 50vw';

/** The item's costs at the quoted speed: the catalog prices at the default (express); a cart at the other speed re-prices the same lines. */
function costsAt(item: CatalogItem, speed: DeliverySpeed, pricing = tariff): Costs | null {
  if (!item.costs) return null;
  if (speed === catalogDeliverySpeed || item.usd === undefined) return item.costs;
  try {
    // Priced as the cart prices it (lib/market/deals.ts catalogCosts): country tariff, store delivery, guarantee, VAT.
    return catalogCosts(item.product, item.usd, pricing, speed);
  } catch { return item.costs; }
}

/** Up to five colour dots and the number of sizes the store lists, on one line: what the card offers without opening it. */
function Variants({ item, locale }: { item: CatalogItem; locale: Locale }) {
  const cc = catalogCopy[locale];
  const colors = item.attrs.color ?? [], sizes = item.sizes.length;
  if (!colors.length && !sizes) return null;
  return <p className="pcard-variants">
    {colors.length > 0 && <span className="pcard-swatches" role="img" aria-label={cc.colorsCount(colors.length)}>{colors.slice(0, 5).map((color) => <Swatch key={color} family={color} />)}{colors.length > 5 && <small aria-hidden="true">+{colors.length - 5}</small>}</span>}
    {sizes > 0 && <span>{cc.sizesCount(sizes)}</span>}
  </p>;
}

/** Placeholder cards in the shape of the new card while the catalog loads, so the grid keeps its place. */
export function CatalogSkeleton({ count = 8, label }: { count?: number; label: string }) {
  return <div className="finds-grid catalog-skeleton" role="status" aria-label={label}>
    {Array.from({ length: count }, (_, index) => <div className="pcard pcard-skeleton" key={index} aria-hidden="true"><div className="pcard-visual" /><div className="pcard-body"><span /><span /><span /><span /></div></div>)}
  </div>;
}


/** Small brand icon next to a store name (the store filter); nothing for stores outside the directory. */
export function StoreMark({ host }: { host: string }) {
  const brand = brandForHost(host);
  return brand ? <StoreLogo brand={brand} size={18} /> : null;
}
