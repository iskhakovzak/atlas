"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, BadgeCheck, Check, CircleHelp, ClipboardPaste, ExternalLink, PencilLine, Heart, Info, Link2, Loader2, Lock, LogIn, MessageCircle, Minus, PackageCheck, Plus, RotateCcw, ShieldCheck, ShoppingBag, Star, X } from "lucide-react";
import Link from "@/components/site-link";
import { toast } from "@/lib/market/toast";
import { showCartAdded } from "./cart-toast";
import { popHeart } from "@/lib/market/heart-pop";
import { useMarket } from "@/lib/market/store";
import { launchCopy } from "@/lib/market/launch-copy";
import { telegramHelpUrl } from "@/lib/market/telegram-commerce";
import { QuoteViaTelegram, useTelegramQuote } from "./quote-telegram";
import { signInPath } from "@/lib/market/access";
import { catalogOrderVariants, type MerchantFind } from "@/lib/market/catalog";
import { singleCatalogColorLabel } from "@/lib/market/catalog-facets";
import { catalogLinkSeed, catalogLinkPrice, catalogLinkWeight } from "@/lib/market/link-order-context";
import { loadCatalogProduct } from "@/lib/market/catalog-product-client";
import {
  browserStorage,
  choicesFromAction,
  cleanPicks,
  discardPendingCartAdd,
  draftAddress,
  draftChoices,
  draftKeyFor,
  draftVisible,
  forgetLastDraft,
  keepPicks,
  listDrafts,
  markDraftDone,
  ownerTag,
  readDraft,
  readLastDraft,
  removeDraft,
  restoreMode,
  savePendingCartAdd,
  storageWritable,
  writeDraft,
  type CartAddAction,
  type DraftChoices,
  type LinkOrderDraft,
  type LockFields,
} from "@/lib/market/link-order-draft";
import { usePendingCartAdd, type PendingCartAddResult } from "./pending-cart-add";
import {
  cartDeliverySpeed,
  defaultDeliverySpeed,
  defaultCartServiceIds,
  repriceCart,
  storeParcelKey,
  storeDiscount,
  storeShippingEstimateUsd,
  storeShippingRule,
  orderBill,
  flatStoreShippingUsd,
  tariff,
  unknownStoreShippingUsd,
  type CartItem,
  type Product,
} from "@/lib/market/domain";
import { calcCopy, type CalcCopy } from "@/lib/market/calc-copy";
import { productCautions, productCautionText } from "@/lib/market/product-cautions";
import { productCustomsPreview } from "@/lib/market/allowance";
import { BlankBill, sumQuotes } from "./calc-summary";
import { CustomsHow } from "./customs-how";
import { daysRangeFor, deliverySpeedCopy, fasterText } from "@/lib/market/delivery-speed";
import { countries, currencies, currencyForCountry, toUsd, paddedWeight, packagingKg } from "@/lib/market/world";
import { describeSingleColorway } from "@/lib/market/variant-colorway";
import { compareSizes } from "@/lib/market/size-order";
import { brandForHost, heroStores, storeBrands, storefrontLabel, storefrontUrl } from "@/lib/market/store-brands";
import { displayBrand, displayOptionValue, kindLabel, productTitle } from "@/lib/market/product-name";
import { browserStorage as catalogStorage, catalogItemHref, productPath, rememberPendingFavorite } from "@/lib/market/catalog-links";
import { ShareButton } from "./share-button";
import { WordsHelp, wordsNotLink } from "./words-help";
import { looksLikeLink } from "@/lib/market/shared-link";
import { loginPath } from "@/lib/auth/return-to";
import { dealCopy } from "@/lib/market/deal-copy";
import { StoreBadge, StoreLogo } from "./store-logo";
import { DeviceBookmarklet } from "./device-bookmarklet";
import { deliveryRegions, formCountries, formCountryOption, hasCountryTariff } from "@/lib/market/site-content";
import { officialBadgeLabel, officialListing, officialStoreText } from "@/lib/market/official-stores";
import { adidasMenSize } from "@/lib/market/adidas-size-chart";
import {isOrderableVariant, isStockUnconfirmed} from '@/lib/importer/variant-normalization';
import { optionStock } from "@/lib/market/link-order-stock";
import { variantsForSourceColor, variantSourceUrl, variantGallery, variantDisplayPrices, priceLoadable, mergeLoadedVariants } from "@/lib/importer/link-selection";
import { findNikeFootwearSizeRow, getNikeFootwearSizeRows, inferNikeFootwearSizeSystem } from "@/lib/market/nike-size-chart";
import { estimateBoxedWeight, estimatedBoxedWeight, validBoxedWeight, weightCategories } from "@/lib/market/weight";
import {
  safeImage,
  dedupeSafeImages,
  inferProductCategory,
  inferStorefrontCountry,
  type Extracted,
  type ProductVariant,
  type ProductColorwayGallery,
} from "@/lib/importer/extract";
import { WasPrice } from "./market-ui";
import { formatKg, formatPriceUsd, formatSum } from "@/lib/market/format";
import { cartCopy, countryLabel, linkOrderCopy } from "@/lib/market/customer-copy";
import { ScanAssistant } from './scan-assistant';
import type {ScanLine} from '@/lib/market/scan-draft';
import { orderLinkIn } from "@/lib/market/clipboard-link";
import { readClipboardAfterTap } from "@/lib/native/bridge";
import {PasteButton} from '@/components/paste-button';
import {useClipboardLink} from './use-clipboard-link';
import { PhotoWait, ProductGallery } from "./product-gallery";
import { retryOriginal, sizedImage } from "@/lib/market/image-size";
import {
  communityDeals,
  communityEstimatedWeight,
  communityFallbackOptions,
  communityProductCategory,
  hasSelectableDimensions,
} from "@/lib/market/community-deals";
import {uzText} from '@/lib/market/uz-cyrl';
import { optionDisplay } from '@/lib/market/variant-display';
import { chipLength, commonSizePrefix, sizeHeading, withoutSizePrefix } from '@/lib/market/variant-chips';
import { axisLabel, axisOptionState, axisValue, displayProcessorName, hideClosedFrom, pickAxis, picksOf, resolveVariant, variantAxes, withOptionAxes, type AxisPicks } from '@/lib/market/variant-axes';
import {importProductPageRequired,isUzbek,type Locale} from '@/lib/market/i18n';
import {requestImport} from "@/lib/market/import-client";
import {productDetailCopy} from "@/lib/market/product-detail-copy";
import {DetailSection, ProjectedCartDuty, SumBreakdown, SumHero, TrustRow} from "./product-detail";
import {readImportCachePreview} from "@/lib/market/import-cache-preview";
import {updateGuestCart, useGuestCart} from "./use-guest-cart";
import {addGuestLines, estimateGuestCart, type GuestAdd} from "@/lib/market/guest-cart";
import {checkoutCopy} from "@/lib/market/checkout-copy";

/** Puts lines into this browser's guest cart (redesign stage 6); `full` at 20 lines, `ok` false when nothing is kept. */
function addToGuestCart(items: GuestAdd[]) { let full = false; const ok = updateGuestCart((cart) => { const next = addGuestLines(cart, items); full = next.full; return next.cart; }); return { ok: ok && !full, full }; }

const countryAliases:Record<string,string>={'United States':'США','US':'США','AQSh':'США','Spain':'Испания','Ispaniya':'Испания','Germany':'Германия','Germaniya':'Германия','United Kingdom':'Великобритания','Buyuk Britaniya':'Великобритания','France':'Франция','Fransiya':'Франция','Italy':'Италия','Italiya':'Италия','Romania':'Румыния','Ruminiya':'Румыния','China':'Китай','Xitoy':'Китай','Turkey':'Турция','Turkiya':'Турция','Japan':'Япония','Yaponiya':'Япония','South Korea':'Южная Корея','Janubiy Koreya':'Южная Корея','United Arab Emirates':'ОАЭ','BAA':'ОАЭ','Canada':'Канада','Kanada':'Канада','Australia':'Австралия','Avstraliya':'Австралия','Other country':'Другая страна','Boshqa mamlakat':'Другая страна'};
const categoryAliases:Record<string,string>={'Shoes':'Обувь','Oyoq kiyim':'Обувь','Clothing':'Одежда','Kiyim':'Одежда','Electronics':'Электроника','Elektronika':'Электроника','Accessories':'Аксессуары','Aksessuarlar':'Аксессуары','Beauty & care':'Красота и уход','Go‘zallik va parvarish':'Красота и уход','Home & living':'Дом и быт','Uy va maishiy':'Дом и быт','Sports':'Спорт','Boshqa':'Другое','Other':'Другое'};
const canonicalCountry=(value:string)=>countryAliases[value]??value;
const canonicalCategory=(value:string)=>categoryAliases[value]??value;
function cleanColorwayGalleries(value:unknown,base:string):ProductColorwayGallery[]{
  if(!Array.isArray(value))return [];
  const byColor=new Map<string,ProductColorwayGallery>();
  for(const entry of value.slice(0,20)){
    if(!entry||typeof entry!=='object')continue;
    const row=entry as {color?:unknown;colorId?:unknown;images?:unknown};
    const color=typeof row.color==='string'?row.color.trim().slice(0,140):'';
    if(!color||!Array.isArray(row.images))continue;
    const images=dedupeSafeImages(row.images,base,12);
    if(!images.length)continue;
    const colorId=typeof row.colorId==='string'?row.colorId.slice(0,120):undefined;
    const key=colorId??color;
    byColor.set(key,{color,colorId,images:[...new Set([...(byColor.get(key)?.images??[]),...images])].slice(0,12)});
  }
  return [...byColor.values()];
}
function selectedImportedColor(data:Extracted,variants:ProductVariant[],galleries:ProductColorwayGallery[]):string{
  const colors=[...new Set(variants.map(item=>item.color).filter((value):value is string=>Boolean(value)))];
  if(data.selectedVariantColor&&colors.includes(data.selectedVariantColor))return data.selectedVariantColor;
  const image=data.image;
  const imageColor=image?galleries.find(gallery=>gallery.images.includes(image))?.color:undefined;
  if(imageColor&&colors.includes(imageColor))return imageColor;
  return colors.length===1?colors[0]:'';
}
function displayCategoryName(value:string,locale:Locale){
  const canonical=canonicalCategory(value);
  if(locale==='ru')return canonical;
  const labels=isUzbek(locale)
    ? uzText(locale, {'Обувь':'Oyoq kiyim','Одежда':'Kiyim','Электроника':'Elektronika','Аксессуары':'Aksessuarlar','Красота и уход':'Go‘zallik va parvarish','Дом и быт':'Uy va maishiy','Спорт':'Sport','Другое':'Boshqa'})
    : {'Обувь':'Shoes','Одежда':'Clothing','Электроника':'Electronics','Аксессуары':'Accessories','Красота и уход':'Beauty & care','Дом и быт':'Home & living','Спорт':'Sports','Другое':'Other'};
  return labels[canonical as keyof typeof labels]??canonical;
}
/** Units left as the store reports them (only eBay does); empty when unknown — never guessed. */
function stockText(item: ProductVariant | undefined, k: CalcCopy) {
  if (item?.quantity !== undefined) return item.quantity === 0 ? k.outOfStock : k.stockLeft(item.quantity);
  if (item?.quantityMoreThan !== undefined) return k.stockMore(item.quantityMoreThan);
  return "";
}
/** At most 10 of one option, or fewer when the store reports less stock. */
const maxFor = (item: ProductVariant | undefined) => Math.max(1, Math.min(10, item?.quantity ?? 10));

function Stepper({ value, max, label, k, onChange }: { value: number; max: number; label: string; k: CalcCopy; onChange: (value: number) => void }) {
  return <span className="lo-stepper" role="group" aria-label={label}>
    <button type="button" aria-label={k.less} disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus size={16} aria-hidden="true" /></button>
    <output aria-live="polite">{value}</output>
    <button type="button" aria-label={k.more} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Plus size={16} aria-hidden="true" /></button>
  </span>;
}

/** Options without named axes ("128 GB", "Set of 2"), one chip each; the customer can pick several. No prices on chips. */
function OptionChips({ variants, picked, k, onToggle, format }: { format:(value:number)=>string; variants: ProductVariant[]; picked: Record<string, number>; k: CalcCopy; onToggle: (item: ProductVariant) => void }) {
  const shown = optionDisplay(variants);
  const wide = variants.some(item => shown.text(item).length > 6);
  return <div className={"variant-options vp-chips lo-option-chips" + (wide ? " vp-wide" : "")} style={{ "--vp-chip-ch": chipLength(variants.map(shown.text)) } as CSSProperties}>{variants.map(item => <button type="button" key={item.label} title={item.label} aria-label={[item.label, item.price !== undefined ? format(item.price) : "", stockText(item, k)].filter(Boolean).join(", ")} aria-pressed={Boolean(picked[item.label])} disabled={!isOrderableVariant(item)} onClick={() => onToggle(item)}>
    <span>{shown.text(item)}</span>
  </button>)}</div>;
}

/**
 * One picker for options with several axes (2 November 2026, owner: "сделай везде один стандарт"): instead of every
 * combination as a wide button ("Regular · 2XL · Black / White $13"), each axis is its own row — a short size type as a
 * segmented switch, sizes and the rest as small chips — and the combination is found from the picks
 * (lib/market/variant-axes.ts). Values that no longer form an option with the earlier picks are struck out (or, on a
 * long axis, left out); a pick that conflicts resets the later picks. Prices stay in the sum, not on the chips.
 */
function AxisPicker({ variants, chosen, k, tx, format, onChoose }: { variants: ProductVariant[]; chosen?: ProductVariant; k: CalcCopy; tx: (ru: string, uz: string, en: string) => string; format: (value: number) => string; onChoose: (item: ProductVariant | undefined) => void }) {
  const axes = useMemo(() => variantAxes(variants), [variants]);
  const [picks, setPicks] = useState<AxisPicks>(() => picksOf(chosen, axes));
  // The option this picker last named; a different one from outside (a restored draft, the × in the list) is shown.
  const reported = useRef(chosen?.label ?? "");
  useEffect(() => {
    const label = chosen?.label ?? "";
    if (label === reported.current) return;
    reported.current = label;
    setPicks(picksOf(chosen, axes));
  }, [chosen, axes]);
  function pick(axis: string, value: string) {
    const next = pickAxis(variants, axes, picks, axis, value);
    setPicks(next);
    const found = resolveVariant(variants, axes, next);
    reported.current = found?.label ?? "";
    onChoose(found);
  }
  return <div className="vp-axes">{axes.map(axis => {
    const [ru, uz, en] = axisLabel(axis.name);
    const label = tx(ru, uz, en);
    const display = (value:string) => axis.name === 'Processor' ? displayProcessorName(value) : displayOptionValue(value, axis.kind);
    const states = axis.values.map(value => ({ value, open: axisOptionState(variants, axes, picks, axis.name, value) === "open" }));
    const shown = axis.values.length > hideClosedFrom ? states.filter(item => item.open || picks[axis.name] === item.value) : states;
    const segmented = axis.kind === "fit" && axis.values.length <= 4;
    const wide = shown.some(item => item.value.length > 6);
    const current = picks[axis.name];
    // Sizes of one system ("US 6", "US 6.5") name it once in the heading; the chips show the numbers (29.11.2026).
    const prefix = axis.kind === "size" ? commonSizePrefix(shown.map(item => display(item.value))) : undefined;
    const chipText = (value: string) => withoutSizePrefix(display(value), prefix);
    return <div className="variant-step vp-axis" key={axis.name} role="group" aria-label={sizeHeading(label, prefix)}>
      <div className="vp-head"><b>{sizeHeading(label, prefix)}</b><span className={current ? undefined : "vp-hint"}>{current ? display(current) : (axis.kind === "size" ? tx("Выберите размер", "O‘lchamni tanlang", "Choose a size") : tx("Выберите", "Tanlang", "Choose"))}</span></div>
      <div className={"variant-options " + (segmented ? "vp-seg" : "vp-chips" + (wide ? " vp-wide" : ""))} style={segmented ? undefined : { "--vp-chip-ch": chipLength(shown.map(item => chipText(item.value))) } as CSSProperties}>{shown.map(item => {
        const only = variants.filter(option => axisValue(option, axis.name) === item.value);
        const lowest = only.map(option => option.price).filter((price): price is number => typeof price === "number" && price > 0).sort((a, b) => a - b)[0];
        return <button type="button" key={item.value} title={item.value} aria-pressed={current === item.value} disabled={!item.open} aria-label={[display(item.value), item.open ? (lowest ? tx(`от ${format(lowest)}`, `${format(lowest)} dan`, `from ${format(lowest)}`) : "") : k.outOfStock].filter(Boolean).join(", ")} onClick={() => pick(axis.name, item.value)}><span>{prefix && <span className="sr-only">{prefix} </span>}{chipText(item.value)}</span></button>;
      })}</div>
    </div>;
  })}</div>;
}

/**
 * While the store is being asked, in place of the option picker: what is happening and what comes next.
 * Only the first step moves on by time (the request to the store is out); the price is never shown as checked before the answer.
 */
function StoreCheck({ host, locale }: { host: string; locale: Locale }) {
  const [step, setStep] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timers = [window.setTimeout(() => setStep(1), 1200), window.setTimeout(() => setSlow(true), 9000)];
    return () => timers.forEach(window.clearTimeout);
  }, []);
  const tx = (ru: string, uz: string, en: string) => locale === "ru" ? ru : isUzbek(locale) ? uzText(locale, uz) : en;
  const store = host || tx("магазина", "do‘kon", "store");
  const steps = [
    tx(`Открываем страницу ${store}`, `${store} sahifasini ochyapmiz`, `Opening the ${store} page`),
    tx("Сверяем цену и варианты", "Narx va variantlarni solishtiryapmiz", "Checking the price and options"),
    tx("Считаем итог с доставкой в Ташкент", "Toshkentga yetkazish bilan jamini hisoblaymiz", "Working out the total with delivery to Tashkent"),
  ];
  return <section className="lo-card lo-variant lo-check" role="status" aria-live="polite">
    <div className="lo-check-head">
      <span className="lo-check-orb" aria-hidden="true"><Loader2 className="spin" size={20} /></span>
      <span><b>{tx("Проверяем товар в магазине", "Tovarni do‘konda tekshiryapmiz", "Checking the item with the store")}</b>
        <small>{slow ? tx("Магазин отвечает дольше обычного — подождите ещё немного.", "Do‘kon odatdagidan sekinroq javob bermoqda — biroz kuting.", "The store is slower than usual — please wait a little longer.") : tx("Обычно это занимает несколько секунд.", "Odatda bu bir necha soniya oladi.", "This usually takes a few seconds.")}</small></span>
    </div>
    <ol className="lo-check-steps">{steps.map((label, index) => <li key={index} data-state={index < step ? "done" : index === step ? "current" : "next"}>
      <span className="lo-check-mark" aria-hidden="true">{index < step && <Check size={14} strokeWidth={3} />}</span>{label}
    </li>)}</ol>
    <div className="lo-check-bar" aria-hidden="true"><i /></div>
  </section>;
}

/** The bill's outline while the price is checked, so the total does not jump in from nowhere. */
function BillPlaceholder() {
  return <div className="lo-skel-bill" aria-hidden="true">
    <div><span className="lo-skel" /><span className="lo-skel" /></div>
    <div><span className="lo-skel" /><span className="lo-skel" /></div>
    <div><span className="lo-skel" /><span className="lo-skel" /></div>
    <div className="lo-skel-total"><span className="lo-skel" /><span className="lo-skel" /></div>
  </div>;
}

/**
 * Values Atlas loaded (from the store or its catalog): calm "label — value" lines with a lock, not inputs.
 * `rule`: a value an Atlas rule sets (free store delivery above the threshold), with an info mark instead of a lock.
 */
function LockedFacts({ rows, hint, stack = false, rule = false }: { rows: { id: string; label: string; value: string }[]; hint: string; stack?: boolean; rule?: boolean }) {
  return <dl className={"lo-facts" + (stack ? " stack" : "") + (rule ? " rule" : "")}>{rows.map(row => <div key={row.id} id={row.id} tabIndex={-1}>
    <dt>{row.label}</dt>
    <dd>{rule ? <Info size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />}<span>{row.value || "—"}</span>{hint && <span className="sr-only"> ({hint})</span>}</dd>
  </div>)}</dl>;
}

/** The cart beside the order button: its unit count bumps when something is added (the banner on top confirms what). */
function CartEntry({ count, label, compact = false }: { count: number; label: string; compact?: boolean }) {
  return <Link className={"lo-cart-entry" + (compact ? " compact" : "")} href="/cart" aria-label={`${label}: ${count}`}>
    <ShoppingBag size={compact ? 20 : 18} aria-hidden="true" />{!compact && <span>{label}</span>}<b key={count}>{count}</b>
  </Link>;
}


// The chosen colour in a sideways row of colours is scrolled into view without moving the page.
function keepChosenColourInView(row: HTMLElement) {
  const chosen = row.querySelector<HTMLElement>('button[aria-pressed="true"]');
  if (!chosen || row.scrollWidth <= row.clientWidth) return;
  const left = chosen.offsetLeft - row.offsetLeft, right = left + chosen.offsetWidth;
  if (left < row.scrollLeft || right > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, left - (row.clientWidth - chosen.offsetWidth) / 2);
}

/** /order-by-link: the link form, then the product page of the pasted link. */
export function GlobalLinkOrder() {
  return <ProductOrder />;
}

/**
 * The one product page (redesign stage 5, 1 November 2026). `mode="link"`: /order-by-link, the product from `?url=`
 * (and `?catalog=` / `?deal=`), checked with the store when it opens. `mode="catalog"`: an Atlas catalog card — in the
 * catalog's sheet or at /catalog/p/[id] — shown from its stored data without asking the store on opening (the guests'
 * import limit is shared); the server checks it with the store when it is added, and a changed price reloads it here.
 * `inSheet`: inside the catalog's bottom sheet or side panel (the total bar sticks to the sheet, not the window).
 */
export function ProductOrder({ mode = "link", product, inSheet = false, chosenVariant }: { mode?: "link" | "catalog"; product?: MerchantFind; inSheet?: boolean; chosenVariant?: string } = {}) {
  const { ready, status, error: accountError, user, refresh, pricing, state, act, lastActionError, catalogProducts, loadCatalog, telegramBot } = useMarket();
  // Delivery is chosen in the cart; both guest and account estimates follow that choice.
  const { cart: guestCart } = useGuestCart();
  const guestLines = useMemo(() => status === "guest" ? estimateGuestCart(guestCart, pricing) : null, [status, guestCart, pricing]);
  const currentCart = guestLines ?? state.cart;
  const previewSpeed = status === "guest" ? guestCart.speed ?? defaultDeliverySpeed : cartDeliverySpeed(currentCart);
  // The heart beside a catalog item's name: the same favourites as in the catalog.
  const [favoriteBusy] = useState(false);
  const lang=state.communication.language;
  const supportHref=telegramHelpUrl(telegramBot,lang);
  const freeFrom=`$${pricing.storeShippingFreeFromUsd??tariff.storeShippingFreeFromUsd}`;
  // The store-delivery hold from the tariff constant, never typed into the copy.
  const holdText=`$${flatStoreShippingUsd}`;
  const c=lang==='ru'?{over:'ПОКУПКИ СО ВСЕГО МИРА',choose:'Выберите свой вариант',order:'Заказ по ссылке',checkPrice:'Проверьте размер и цену перед добавлением.',paste:'Вставьте ссылку — Atlas заполнит доступные данные.',loading:'Загружаем цену и варианты из магазина…',selected:'Товар уже выбран. Проверьте вариант и добавьте его в корзину.',edit:'Изменить ссылку',linkStep:'Ссылка на товар',stores:'eBay, Zara, Mango, Amazon и другие магазины.',storePage:'Страница магазина',get:'Получаем данные…',load:'Загрузить товар',directory:'Магазины для заказа по ссылке',storeHint:'Выбирайте региональную витрину по ссылке. Atlas считает итог с доставкой.',search:'Магазин или категория',enhanced:'цена + варианты',otherMatches:'Другие совпадения',allStores:'Все остальные магазины',notFound:'Этого магазина нет в списке. Отправьте его оператору — он проверит магазин.',login:'Войдите в личный кабинет: автозагрузка защищена, а товар сохранится в вашей корзине.',original:'Открыть оригинал в магазине',loaded:'Что загрузилось и что нужно проверить',availability:'Проверьте наличие в магазине',availabilityHint:'Откройте страницу товара, проверьте выбранный размер или вариант и вернитесь с ответом.',openStore:'Открыть магазин',available:'Есть в наличии',unavailable:'Нет в наличии',openFirst:'Сначала откройте страницу магазина — после возврата кнопки ответа станут доступны.',thanks:'Спасибо. Можно проверить остальные данные и продолжить.',removed:'Товар не будет добавлен. Администратор получил сообщение для проверки.',dataStep:'Проверьте данные',name:'Название товара',namePlaceholder:'Название со страницы магазина',shipCountry:'Страна фактической отправки',countryLabel:'Страна отправки',currency:'Валюта магазина',otherCountry:'Укажите страну',price:'Цена товара',atlasShipping:'До склада Atlas',change:'изменить',useShipping:'Использовать доставку до склада Atlas',shippingNote:`Это доставка от магазина до склада Atlas. Если магазин её не указал, держим резерв ${holdText} отдельно от суммы к оплате — один на заказ из магазина и только при товарах из него дешевле ${freeFrom}.`,category:'Категория',weight:'Вес товара с коробкой, кг',weightDetails:'Как уточняется вес доставки',forCalc:'для расчёта',variant:'Вариант товара',color:'Цвет',size:'Размер / модель',selectColor:'Выберите цвет',selectVariant:'Выберите вариант',selectSize:'Выберите размер',none:'Нет',photo:'Фото товара — автоматически или по ссылке',image:'Адрес изображения',verified:'Я проверил данные и выбранный вариант.',add:'В корзину',adding:'Добавляем в корзину…',gallery:'Фотографии магазина',uz:'Узбекистан',empty:'Ваш товар появится здесь',fresh:'Когда проверены данные',freshText:'Atlas автоматически сверяет цену, валюту и выбранный вариант с магазином.',declaration:'Черновик декларации',cost:'Состав стоимости',reserve:`${holdText} — резерв на доставку магазина, один на заказ из этого магазина; в сумму к оплате не входит. При товарах от ${freeFrom} резерва нет. Фактическую сумму менеджер подтвердит после оформления.`,subtotal:'Промежуточный итог',estimate:'Итого с доставкой',emptyQuote:'Вставьте ссылку или заполните цену и вес.'}:{over:isUzbek(lang)?uzText(lang, 'DUNYODAN XARIDLAR'):'SHOP THE WORLD',choose:isUzbek(lang)?uzText(lang, 'Variantni tanlang'):'Choose your option',order:isUzbek(lang)?uzText(lang, 'Havola orqali buyurtma'):'Order by link',checkPrice:isUzbek(lang)?uzText(lang, 'Qo‘shishdan oldin o‘lcham va narxni tekshiring.'):'Check the size and price before adding.',paste:isUzbek(lang)?uzText(lang, 'Havolani kiriting — Atlas ma’lumotlarni to‘ldiradi.'):'Paste a link — Atlas will fill in the details.',loading:isUzbek(lang)?uzText(lang, 'Do‘kondan narx va variantlar yuklanmoqda…'):'Loading price and options from the store…',selected:isUzbek(lang)?uzText(lang, 'Tovar tanlandi. Variantni tekshirib savatga qo‘shing.'):'The item is selected. Check the option and add it to your cart.',edit:isUzbek(lang)?uzText(lang, 'Havolani o‘zgartirish'):'Change link',linkStep:isUzbek(lang)?uzText(lang, 'Tovar havolasi'):'Item link',stores:isUzbek(lang)?uzText(lang, 'eBay, Zara, Mango, Amazon va boshqa do‘konlar.'):'eBay, Zara, Mango, Amazon and more.',storePage:isUzbek(lang)?uzText(lang, 'Do‘kon sahifasi'):'Store page',get:isUzbek(lang)?uzText(lang, 'Ma’lumot olinmoqda…'):'Getting product data…',load:isUzbek(lang)?uzText(lang, 'Tovarni yuklash'):'Load item',directory:isUzbek(lang)?uzText(lang, 'Havola orqali buyurtma do‘konlari'):'Stores for link orders',storeHint:isUzbek(lang)?uzText(lang, 'Havola orqali mintaqaviy vitrinani tanlang. Atlas yetkazish bilan hisoblaydi.'):'Choose a regional storefront. Atlas calculates the total with delivery.',search:isUzbek(lang)?uzText(lang, 'Do‘kon yoki kategoriya'):'Store or category',enhanced:isUzbek(lang)?uzText(lang, 'narx + variantlar'):'price + options',otherMatches:isUzbek(lang)?uzText(lang, 'Boshqa moslar'):'Other matches',allStores:isUzbek(lang)?uzText(lang, 'Boshqa barcha do‘konlar'):'All other stores',notFound:isUzbek(lang)?uzText(lang, 'Bu do‘kon ro‘yxatda yo‘q. Uni operatorga yuboring — u do‘konni tekshiradi.'):'This store is not on the list. Send it to an operator — they will review the store.',login:isUzbek(lang)?uzText(lang, 'Kabinetga kiring: avtomatik yuklash himoyalangan va tovar savatda saqlanadi.'):'Sign in: automatic import is protected and the item will be saved to your cart.',original:isUzbek(lang)?uzText(lang, 'Do‘kondagi asl sahifani ochish'):'Open original store page',loaded:isUzbek(lang)?uzText(lang, 'Nimalar yuklandi va nimani tekshirish kerak'):'What loaded and what to check',availability:isUzbek(lang)?uzText(lang, 'Do‘kondagi mavjudlikni tekshiring'):'Check availability in the store',availabilityHint:isUzbek(lang)?uzText(lang, 'Tovar sahifasini oching, tanlangan o‘lcham yoki variantni tekshiring va javob bilan qayting.'):'Open the item page, check the selected size or option, and return with your answer.',openStore:isUzbek(lang)?uzText(lang, 'Do‘konni ochish'):'Open store',available:isUzbek(lang)?uzText(lang, 'Mavjud'):'In stock',unavailable:isUzbek(lang)?uzText(lang, 'Mavjud emas'):'Out of stock',openFirst:isUzbek(lang)?uzText(lang, 'Avval do‘kon sahifasini oching — qaytgach javob tugmalari yoqiladi.'):'Open the store page first; the answer buttons will unlock when you return.',thanks:isUzbek(lang)?uzText(lang, 'Rahmat. Qolgan ma’lumotlarni tekshirib davom eting.'):'Thanks. Check the remaining details to continue.',removed:isUzbek(lang)?uzText(lang, 'Tovar qo‘shilmaydi. Administrator tekshiradi.'):'The item will not be added. An administrator will review it.',dataStep:isUzbek(lang)?uzText(lang, 'Ma’lumotlarni tekshiring'):'Check the details',name:isUzbek(lang)?uzText(lang, 'Tovar nomi'):'Item name',namePlaceholder:isUzbek(lang)?uzText(lang, 'Do‘kon sahifasidagi nom'):'Name from the store page',shipCountry:isUzbek(lang)?uzText(lang, 'Haqiqiy jo‘natish mamlakati'):'Actual dispatch country',countryLabel:isUzbek(lang)?uzText(lang, 'Jo‘natish mamlakati'):'Dispatch country',currency:isUzbek(lang)?uzText(lang, 'Do‘kon valyutasi'):'Store currency',otherCountry:isUzbek(lang)?uzText(lang, 'Mamlakatni kiriting'):'Enter country',price:isUzbek(lang)?uzText(lang, 'Tovar narxi'):'Item price',atlasShipping:isUzbek(lang)?uzText(lang, 'Atlas omborigacha'):'To Atlas warehouse',change:isUzbek(lang)?uzText(lang, 'o‘zgartirish'):'edit',useShipping:isUzbek(lang)?uzText(lang, 'Atlas omborigacha yetkazishni ishlatish'):'Use delivery to Atlas warehouse',shippingNote:isUzbek(lang)?uzText(lang, `Bu do‘kondan Atlas omborigacha yetkazish. Do‘kon uni ko‘rsatmagan bo‘lsa, ${holdText} zaxirani to‘lov summasidan alohida ushlab turamiz — do‘kondan bitta buyurtmaga bir marta va faqat tovarlar ${freeFrom} dan kam bo‘lsa.`):`This is store-to-Atlas delivery. If the store does not state it, we hold a ${holdText} reserve apart from the amount to pay — once per store order, and only when items from that store cost less than ${freeFrom}.`,category:isUzbek(lang)?uzText(lang, 'Kategoriya'):'Category',weight:isUzbek(lang)?uzText(lang, 'Qutidagi og‘irlik, kg'):'Boxed weight, kg',weightDetails:isUzbek(lang)?uzText(lang, 'Yetkazish og‘irligi qanday aniqlanadi'):'How delivery weight is refined',forCalc:isUzbek(lang)?uzText(lang, 'hisoblash uchun'):'for calculation',variant:isUzbek(lang)?uzText(lang, 'Tovar varianti'):'Item option',color:isUzbek(lang)?uzText(lang, 'Rang'):'Color',size:isUzbek(lang)?uzText(lang, 'O‘lcham / model'):'Size / model',selectColor:isUzbek(lang)?uzText(lang, 'Rangni tanlang'):'Choose a color',selectVariant:isUzbek(lang)?uzText(lang, 'Variantni tanlang'):'Choose an option',selectSize:isUzbek(lang)?uzText(lang, 'O‘lchamni tanlang'):'Choose a size',none:isUzbek(lang)?uzText(lang, 'Yo‘q'):'Unavailable',photo:isUzbek(lang)?uzText(lang, 'Tovar surati — avtomatik yoki havola orqali'):'Product photo — automatic or by link',image:isUzbek(lang)?uzText(lang, 'Rasm manzili'):'Image URL',verified:isUzbek(lang)?uzText(lang, 'Ma’lumot va variantni tekshirdim.'):'I checked the details and selected option.',add:isUzbek(lang)?uzText(lang, 'Savatga'):'Add to cart',adding:isUzbek(lang)?uzText(lang, 'Savatga qo‘shilmoqda…'):'Adding to cart…',gallery:isUzbek(lang)?uzText(lang, 'Do‘kon rasmlari'):'Store photos',uz:isUzbek(lang)?uzText(lang, 'O‘zbekiston'):'Uzbekistan',empty:isUzbek(lang)?uzText(lang, 'Tovaringiz shu yerda paydo bo‘ladi'):'Your item will appear here',fresh:isUzbek(lang)?uzText(lang, 'Ma’lumot qachon tekshirildi'):'When the data was checked',freshText:isUzbek(lang)?uzText(lang, 'Atlas narx, valyuta va tanlangan variantni do‘kon bilan avtomatik solishtiradi.'):'Atlas automatically verifies the price, currency and selected option with the store.',declaration:isUzbek(lang)?uzText(lang, 'Deklaratsiya qoralamasi'):'Declaration draft',cost:isUzbek(lang)?uzText(lang, 'Narx tarkibi'):'Cost breakdown',reserve:isUzbek(lang)?uzText(lang, `${holdText} — do‘kon yetkazishi uchun zaxira, shu do‘kondan bitta buyurtmaga bir marta; to‘lov summasiga kirmaydi. Tovarlar ${freeFrom} yoki undan qimmat bo‘lsa, zaxira yo‘q. Haqiqiy summani menejer rasmiylashtirilgach tasdiqlaydi.`):`${holdText} is the store-delivery reserve, once per order from this store, kept apart from the amount to pay. From ${freeFrom} of items there is no reserve. A manager confirms the actual amount after checkout.`,subtotal:isUzbek(lang)?uzText(lang, 'Oraliq jami'):'Interim total',estimate:isUzbek(lang)?uzText(lang, 'Yetkazish bilan jami'):'Total with delivery',emptyQuote:isUzbek(lang)?uzText(lang, 'Havolani kiriting yoki narx va og‘irlikni to‘ldiring.'):'Paste a link or enter price and weight.'};
  const tx=(ru:string,uz:string,en:string)=>lang==='ru'?ru:isUzbek(lang)?uzText(lang, uz):en;
  const lc = linkOrderCopy[lang];
  const checkedText=tx('Atlas уже проверил цену и валюту в магазине.','Atlas narx va valyutani do‘konda tekshirib bo‘ldi.','Atlas has already checked the price and currency with the store.');
  // Same words as the home link field (home-copy `hero.invalid`); the copy itself stays out of this page's chunk.
  const invalidLinkText=tx('Вставьте полную ссылку на страницу товара — она начинается с https://','Tovar sahifasining to‘liq havolasini qo‘ying — u https:// bilan boshlanadi','Paste the full product page link — it starts with https://');
  // Short enough not to be cut at 375 px; the same meaning as the phone bar's «Войти и добавить»: after sign-in the item goes to the cart.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pd = productDetailCopy[lang];
  // A catalog card is its own product: no address parameters and no link form (the sheet sits over /catalog).
  const catalogMode = mode === "catalog" && Boolean(product?.sourceUrl);
  const requestedUrl = catalogMode ? product!.sourceUrl! : searchParams.get("url") ?? "";
  const catalogId = catalogMode ? product!.id : searchParams.get("catalog") ?? "";
  const autoLoadKey = `${catalogId}:${requestedUrl}`;
  const catalogContextKey = !catalogMode && catalogId && requestedUrl ? autoLoadKey : "";
  const isSourcedFlow = Boolean(requestedUrl);
  // A community deal in the catalog keeps its deal options, as its old order link (findOrderUrl) did.
  const dealSeed = catalogMode
    ? (product!.priceNeedsConfirmation ? undefined : communityDeals.find(item => item.id === product!.id && item.url === requestedUrl))
    : communityDeals.find(item => item.id === searchParams.get("deal") && item.url === requestedUrl);
  const dealOptions: ProductVariant[] = dealSeed ? communityFallbackOptions(dealSeed).map(item => ({ ...item, available: true })) : [];
  const dealBoxedWeight = dealSeed ? Math.max(0.1, communityEstimatedWeight(dealSeed) - 0.5) : undefined;
  /** The catalog card behind a link: the card itself in catalog mode, else the one `?catalog=` names (lib/market/link-order-context.ts). */
  // A `?catalog=` link uses its full card or falls back to the catalog summary when the detail request fails.
  const [linkCatalog, setLinkCatalog] = useState<{ key: string; full: MerchantFind | null } | null>(null);
  const linkCatalogFull = linkCatalog?.key === catalogContextKey ? linkCatalog.full : null;
  const seedFor = (link = requestedUrl): MerchantFind | undefined => catalogMode ? (link === requestedUrl ? product : undefined) : catalogLinkSeed(linkCatalogFull?.id === catalogId ? [linkCatalogFull] : catalogProducts, catalogId, requestedUrl, link);
  const seed = seedFor();
  const seedPrice = catalogLinkPrice(seed);
  const seedOptions: ProductVariant[] = seed ? catalogOrderVariants(seed) : [];
  const fallbackOptions = seedOptions.length ? seedOptions : dealOptions;
  const seedImages = seed
    ? dedupeSafeImages([seed.image, ...(seed.sourceImages ?? [])], seed.sourceUrl ?? requestedUrl)
    : dealSeed?.image ? [dealSeed.image] : [];
  const fallbackBoxedWeight = catalogLinkWeight(seed) ?? dealBoxedWeight;
  // A current catalog card opens ready to choose from its stored options, priced as the load below would price them; a
  // dated card (or one without a recorded price) is checked with the store as before.
  const seedSelectable: ProductVariant[] = catalogMode && seed && !seed.priceNeedsConfirmation && seedPrice
    ? seedOptions.filter(isOrderableVariant).filter(item => (item.price ?? seedPrice.amount) > 0 || priceLoadable(item, seed.sourceUrl))
    : [];
  const seedReady = seedSelectable.length > 0;
  // A dated catalog card (or one without options to choose) waits for one tap before the store is asked: opening cards
  // must not spend the guests' shared import limit (lib/market/import-preview.ts).
  const datedCatalog = catalogMode && !seedReady;
  const seedColors = [...new Set(seedSelectable.map(item => item.color).filter((value): value is string => Boolean(value)))];
  // Opened from a cart line: that line's option is chosen from the start (colour, size, its price and photo).
  const chosenSeed = seedReady && chosenVariant ? withOptionAxes(seedSelectable).find(item => item.label === chosenVariant) : undefined;
  const [url, setUrl] = useState(() => requestedUrl);
  const [source, setSource] = useState(seed?.sourceUrl ?? dealSeed?.url ?? ""),
    [name, setName] = useState(seed?.name ?? dealSeed?.title ?? ""),
    [brand, setBrand] = useState(seed?.brand ?? dealSeed?.store ?? ""),
    [declaration, setDeclaration] = useState(""),
    [currency, setCurrency] = useState(seed?.sourceCurrency ?? "USD"),
    [amount, setAmount] = useState(chosenSeed?.price !== undefined ? String(chosenSeed.price) : seedPrice ? String(seedPrice.amount) : dealSeed ? String(dealSeed.price) : ""),
    // The store's own "before the discount" price from the import (Shopify), in the store currency.
    [importReference, setImportReference] = useState<number | undefined>(undefined),
    [shipping, setShipping] = useState(String(seed?.sourceShippingEstimated === false ? seed.sourceShippingUsd ?? 0 : storeShippingEstimateUsd(seed?.sourceShippingUsd))),
    [shippingCurrency, setShippingCurrency] = useState(seed?.sourceShippingCurrency ?? "USD"),
    [shippingEstimated, setShippingEstimated] = useState(seed?.sourceShippingEstimated ?? true),
    [weight, setWeight] = useState(fallbackBoxedWeight ? String(fallbackBoxedWeight) : ""),
    [country, setCountry] = useState(canonicalCountry(seed?.country ?? "США")),
    [otherCountry, setOtherCountry] = useState(""),
    [category, setCategory] = useState(seed?.category ?? (dealSeed ? communityProductCategory(dealSeed) : "Другое")),
    [variant, setVariant] = useState(chosenSeed ? chosenSeed.label : seedReady ? (seedSelectable.length === 1 ? seedSelectable[0].label : "") : fallbackOptions.length === 1 ? fallbackOptions[0].label : ""),
    [rawVariants, setVariants] = useState<ProductVariant[]>(seedReady ? seedSelectable : fallbackOptions),
    [selectedColor, setSelectedColor] = useState(chosenSeed?.color ?? (seedColors.length === 1 ? seedColors[0] : "")),
    // The colour under the pointer or focus, named in full in the step heading while a long row of colours is shown.
    [colourPeek, setColourPeek] = useState(""),
    [selectedSize, setSelectedSize] = useState(chosenSeed?.size ?? ""),
    [image, setImage] = useState(chosenSeed?.image ?? seed?.image ?? dealSeed?.image ?? ""),
    [images, setImages] = useState<string[]>(seedImages),
    [colorwayImages, setColorwayImages] = useState<ProductColorwayGallery[]>(() => seedReady ? cleanColorwayGalleries(seed!.sourceColorwayImages, seed!.sourceUrl ?? requestedUrl) : []),
    [busy, setBusy] = useState(false),
    [adding, setAdding] = useState(false),
    [showSourceForm, setShowSourceForm] = useState(() => !requestedUrl),
    [note, setNote] = useState(seed ? tx(`Данные из подборки ${seed.store} на ${seed.observedOn}. Atlas сверяет цену и вариант с магазином при добавлении в корзину. Вес — оценка Atlas: склад взвесит посылку.`, `${seed.store} to‘plamidagi ma’lumotlar, ${seed.observedOn}. Atlas savatga qo‘shishda narx va variantni do‘kon bilan solishtiradi. Vazn — Atlas bahosi: ombor jo‘natmani tortadi.`, `Data from the ${seed.store} selection as of ${seed.observedOn}. Atlas checks the price and option with the store when you add the item to the cart. Weight is an Atlas estimate: the warehouse weighs the parcel.`) : dealSeed ? tx(`Цена и фото сохранены из подборки на ${dealSeed.observedOn}. Atlas сейчас сверяет их с магазином.`, `Narx va surat ${dealSeed.observedOn} sanadagi to‘plamdan olingan. Atlas hozir ularni do‘kon bilan solishtirmoqda.`, `Price and photo saved from the selection on ${dealSeed.observedOn}. Atlas is checking them with the store now.`) : ""),
    [weightOrigin, setWeightOrigin] = useState(tx("Оценка по категории","Kategoriya bo‘yicha taxmin","Category estimate")),
    [sourceCheckStatus, setSourceCheckStatus] = useState<'idle'|'checking'|'verified'|'failed'|'manual'|'catalog'>(seedReady ? 'catalog' : 'idle'),
    // Why the automatic import failed, in the store's words when the link is at fault, and whether the owner was told.
    [importProblem, setImportProblem] = useState<{text?: string; known: boolean; retry?: boolean} | null>(null),
    [importedAt, setImportedAt] = useState<number | undefined>(seedReady ? seed!.sourceCheckedAt : undefined),
    [sourceExpiresAt, setSourceExpiresAt] = useState<number | undefined>(),
    [formIssue, setFormIssue] = useState(""),
    // The field the message under the add button is about: marked invalid only while that message is shown.
    [issueField, setIssueField] = useState<{ id: string; message: string } | null>(null),
    // A link that is not a store page: said under the link field in the page language, not by the browser or a toast.
    [linkError, setLinkError] = useState(""),
    // A store Atlas does not read (manualEntryStoreRoots): the customer confirms the details typed from its page.
    [manualConfirmed, setManualConfirmed] = useState(false),
    [dataOpen, setDataOpen] = useState(false),
    [foundShipping, setFoundShipping] = useState<{
      amount: number;
      currency: string;
      destination?: string;
    } | null>(null);
  // The store's options with the colour and size it named only as options filled in (eBay groups: "Color", "Size"), so
  // every product gets the same colour tiles and size chips (lib/market/variant-axes.ts, 2 November 2026).
  const variants = useMemo(() => withOptionAxes(rawVariants), [rawVariants]);
  // Several options of one product can go to the cart at once: option label → quantity.
  // Also on the first paint of the colours, when a colour arrives already chosen from the link.
  useEffect(() => { document.querySelectorAll<HTMLElement>(".lo-colour-rail").forEach(keepChosenColourInView); }, [selectedColor, variants]);
  const [picked, setPicked] = useState<Record<string, number>>(() => { if (chosenSeed) return { [chosenSeed.label]: 1 }; const start = seedReady ? seedSelectable : fallbackOptions; return start.length === 1 ? { [start[0].label]: 1 } : {}; });
  // One option at a time by default: a tap replaces the choice. "Several or a quantity" turns on the list with
  // quantities (owner, 12 October 2026). A restored draft with several options opens in that mode.
  const [multiPick, setMultiPick] = useState(false);
  // Nike's chart opens from the "?" beside US / EU / UK / CM instead of a line of its own (owner, 12 October 2026).
  const [sizeChartOpen, setSizeChartOpen] = useState(false);
  const manyMode = multiPick || Object.keys(picked).length > 1;
  const [manualQuantity, setManualQuantity] = useState(1);
  const [comment, setComment] = useState("");
  const [commentOpen, setCommentOpen] = useState(false);
  const [weightBasis, setWeightBasis] = useState<"store" | "estimate" | "title" | "catalog" | "customer">(seed ? "catalog" : "estimate");
  const [added, setAdded] = useState<{ lines: number; units: number } | null>(null);
  // Calculation details Atlas filled from the store, shown locked; null until a store check succeeds.
  const [atlasLocks, setAtlasLocks] = useState<LockFields | null>(null);
  // A locked value that would block the order (never expected) is opened for the customer instead of a dead end.
  const [unlocked, setUnlocked] = useState<Partial<LockFields>>({});
  // Options the customer had chosen that the reloaded product no longer sells.
  const [goneOptions, setGoneOptions] = useState<string[]>([]);
  // Finished loads: the customer's earlier choice is applied once the reloaded product is on screen.
  const [loadsDone, setLoadsDone] = useState(0);
  // Bumped when an earlier choice was applied, so the draft is saved even if the choice changed nothing on screen.
  const [choicesApplied, setChoicesApplied] = useState(0);
  // The store's product price from a store check: the price of options it lists without their own.
  const [basePrice, setBasePrice] = useState<number | undefined>(seedReady ? seedPrice!.amount : undefined);
  // The store answered that every option at this link is sold out (lib/market/link-order-stock.ts): the failed check
  // then says «Нет в наличии в магазине» instead of asking to retry for a price.
  const [storeSoldOut, setStoreSoldOut] = useState(false);
  // An earlier choice that could not be applied as it was (the store did not answer, or now lists its own options).
  const [choiceNote, setChoiceNote] = useState("");
  // The link of the unfinished draft that opening the page without a link brought back; named on the page.
  const [resumedFrom, setResumedFrom] = useState("");
  // Whether this device keeps a guest's "add after sign-in"; the button promises it only then.
  const [canKeep, setCanKeep] = useState(true);
  // The page whose saved draft has been looked at; the product is loaded only after that.
  const [draftDecidedFor, setDraftDecidedFor] = useState<string | null>(null);
  const draftDecided = useRef<string | null>(null);
  // Only the latest request to the store fills the form: an older answer arriving late is dropped.
  const loadSeq = useRef(0);
  const importController = useRef<AbortController | null>(null);
  const optionController = useRef<AbortController | null>(null);
  const replacementAttempt = useRef(0);
  const resumeEditedLink = useRef("");
  const cancelImport = useCallback(() => {
    loadSeq.current += 1;
    importController.current?.abort();
    optionController.current?.abort();
  }, []);
  useLayoutEffect(() => () => {
    replacementAttempt.current += 1;
    cancelImport();
  }, [autoLoadKey, cancelImport]);
  // Option pages asked for their price (Amazon ASINs), so each is loaded once per link.
  const optionLoads = useRef(new Set<string>());
  const [optionPricing, setOptionPricing] = useState<string[]>([]);
  const automaticallyLoaded = useRef<string | null>(null);
  const focusLinkField = useRef(false);
  // "Поделиться → Atlas" brought text without a web link (app/share/route.ts): say so once and drop the mark from the address.
  const sharedWithoutLink = !catalogMode && searchParams.get("shared") === "nolink";
  useEffect(() => {
    if (!sharedWithoutLink) return;
    toast.message(lc.sharedNoLink);
    const address = new URL(window.location.href);
    address.searchParams.delete("shared");
    window.history.replaceState(window.history.state, "", address.pathname + address.search + address.hash);
    document.getElementById("source-url")?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per arrival; the language does not reopen it
  }, [sharedWithoutLink]);
  useEffect(() => {
    if (!showSourceForm || !focusLinkField.current) return;
    focusLinkField.current = false;
    document.getElementById("source-url")?.focus();
  }, [showSourceForm]);
  // A catalog card shown from its stored data has nothing to wait for (seedReady).
  const [autoLoadStarted,setAutoLoadStarted]=useState(()=>seedReady?autoLoadKey:"");
  // From the first frame until the store answers the page keeps its shape: the product stays, the rest waits in placeholders.
  const checking=busy||(Boolean(requestedUrl)&&autoLoadStarted!==autoLoadKey);
  // A calculation that did not work offers the operator in Telegram first (app/quote-telegram.tsx, owner 11.12.2026).
  const quoteHref=useTelegramQuote(source,!checking&&(sourceCheckStatus==='manual'||sourceCheckStatus==='failed'),telegramBot,lang);
  // A store link already copied lights up "Вставить" and is fetched in the background (app/use-clipboard-link.ts).
  const clip = useClipboardLink(requestedUrl, !catalogMode);
  // Drafts are kept per page address (link, catalog card or deal) on this device: lib/market/link-order-draft.ts.
  const dealId=dealSeed?.id??"";
  const draftKey=draftKeyFor({pageUrl:requestedUrl,catalogId,dealId});
  // Who is on this device: an account tag, '' for a guest, null until the account is known (or could not be loaded).
  const viewer=status==='authenticated'?ownerTag(user):status==='guest'?'':null;
  const draftRestored=useRef(false),draftCanSkipAutomaticLoad=useRef(false),draftPersistenceReady=useRef(false),prunedFor=useRef("");
  // The customer's choice to apply again once the product is (re)loaded: a stale draft, a price change, a guest add after sign-in.
  const reapply=useRef<DraftChoices|null>(null);
  // Looking at a catalog card (the sheet or /catalog/p/[id]) is not an unfinished order: its draft is kept only once the
  // customer tried to add it (or an earlier try left one), so /order-by-link never brings back a card only browsed.
  const [addTriedFor,setAddTriedFor]=useState("");

  useEffect(() => {
    if (!catalogContextKey) return;
    let active = true;
    async function loadContext() {
      let full: MerchantFind | null = null;
      try { full = await loadCatalogProduct(catalogId); }
      catch {
        // A list already loaded by the provider is reused. Only a failed detail request may need the list.
        if (active) await loadCatalog();
      }
      if (active) setLinkCatalog({ key: catalogContextKey, full });
    }
    void loadContext();
    return () => { active = false; };
  }, [catalogContextKey, catalogId, loadCatalog]);

  // Opening the page without a link brings back the unfinished draft the customer was last working on, at its own address
  // (so back, forward and reload keep it), and says so. A link the customer started typing, or "Next item", clears that
  // pointer. A draft saved under an account waits until the account is known and is never shown to anyone else.
  // Until this is decided the empty link form is not drawn, so it does not flash before the draft.
  // Arriving from "Поделиться → Atlas" without a link is a fresh start: the customer came to paste a new one.
  const [resumeChecked,setResumeChecked]=useState(()=>Boolean(requestedUrl||catalogId||sharedWithoutLink));
  useEffect(()=>{
    if(resumeChecked)return;
    const last=requestedUrl||catalogId?null:readLastDraft(browserStorage());
    if(last?.owner&&status==='loading')return;
    queueMicrotask(()=>{setResumeChecked(true);if(last&&draftVisible(last,viewer))setResumedFrom(last.pageUrl)});
    if(last&&draftVisible(last,viewer))window.history.replaceState(window.history.state,"",draftAddress(last,window.location.search));
  },[resumeChecked,requestedUrl,catalogId,status,viewer]);
  useEffect(()=>{if(!storageWritable(browserStorage()))queueMicrotask(()=>setCanKeep(false))},[]);
  // "Recently checked" on the empty page: this customer's own unfinished items on this device, once the viewer is known.
  const [recentDrafts,setRecentDrafts]=useState<LinkOrderDraft[]>([]);
  const emptyPage=!source&&!requestedUrl;
  useEffect(()=>{
    if(viewer===null||!emptyPage)return;
    let active=true;
    queueMicrotask(()=>{if(active)setRecentDrafts(listDrafts(browserStorage(),viewer))});
    return()=>{active=false};
  },[viewer,emptyPage]);

  // This page's draft: a fresh store check of a plain link comes back as it was, without asking the store again;
  // anything else (stale, failed, a catalog card, a deal) loads the product again and then applies the customer's choice.
  useEffect(()=>{
    if(draftDecided.current===draftKey)return;
    draftRestored.current=false;draftCanSkipAutomaticLoad.current=false;draftPersistenceReady.current=false;reapply.current=null;
    const now=Date.now();
    const found=readDraft(browserStorage(),draftKey,now);
    // A draft saved under an account waits for the account; another account's draft is not this page's.
    if(found?.owner&&status==='loading')return;
    draftDecided.current=draftKey;
    const draft=found&&draftVisible(found,viewer)?found:null;
    if(draft){
      draftRestored.current=true;
      if(restoreMode(draft,now)==='full'){
        draftCanSkipAutomaticLoad.current=true;
        const kept=keepPicks(draft.picked,draft.variants).picked;
        const single=draft.variants.length===1?draft.variants[0].label:'';
        queueMicrotask(()=>{
          setUrl(draft.url||requestedUrl);setSource(draft.source);setName(draft.name);setBrand(draft.brand);setDeclaration(draft.declaration);
          setCurrency(draft.currency);setAmount(draft.amount);setBasePrice(draft.basePrice);setImportReference(draft.importReference);setChoiceNote("");
          setShipping(draft.shipping);setShippingCurrency(draft.shippingCurrency);setShippingEstimated(draft.shippingEstimated);setFoundShipping(draft.foundShipping);
          setWeight(draft.weight);setWeightBasis(draft.weightBasis);setWeightOrigin(draft.weightOrigin);
          setCountry(canonicalCountry(draft.country||'Другая страна'));setOtherCountry(draft.otherCountry);setCategory(canonicalCategory(draft.category||'Другое'));
          setVariants(draft.variants);setVariant(draft.variant||single);setPicked(Object.keys(kept).length||!single?kept:{[single]:1});
          setSelectedColor(draft.selectedColor);setSelectedSize(draft.selectedSize);setManualQuantity(draft.manualQuantity);setComment(draft.comment);
          setImage(draft.image);setImages(dedupeSafeImages(draft.images,draft.source));setColorwayImages(cleanColorwayGalleries(draft.colorwayImages,draft.source));
          setShowSourceForm(false);setNote(draft.note);
          setSourceCheckStatus(draft.sourceCheckStatus);setImportedAt(draft.importedAt);setSourceExpiresAt(draft.sourceExpiresAt);
          setAtlasLocks(draft.sourceCheckStatus==='verified'?draft.locks??null:null);
        });
      }
      else reapply.current=draftChoices(draft);
    }
    draftPersistenceReady.current=true;
    queueMicrotask(()=>setDraftDecidedFor(draftKey));
  },[draftKey,requestedUrl,status,viewer]);

  useEffect(()=>{
    // Not while the store is asked or a choice waits to be applied: an in-between form would overwrite the customer's choice.
    // Not before it is known who is here: the draft is saved under that account (or as a guest's).
    if(!draftPersistenceReady.current||checking||reapply.current||!source||!draftKey||viewer===null)return;
    if(catalogMode&&addTriedFor!==draftKey&&!draftRestored.current)return;
    writeDraft(browserStorage(),draftKey,{
      done:Boolean(added),owner:viewer,pageUrl:requestedUrl,catalogId,dealId,
      url,source,name,brand,declaration,currency,amount,basePrice,importReference,shipping,shippingCurrency,shippingEstimated,foundShipping,
      weight,weightBasis,weightOrigin,country,otherCountry,category,variant,variants,selectedColor,selectedSize,image,images,colorwayImages,
      showSourceForm,note,verified:false,sourceCheckStatus,importedAt,sourceExpiresAt,locks:atlasLocks??undefined,
      picked,manualQuantity,comment,
    },Date.now(),prunedFor.current!==draftKey);
    prunedFor.current=draftKey;
  },[draftKey,viewer,catalogMode,addTriedFor,checking,choicesApplied,added,requestedUrl,catalogId,dealId,url,source,name,brand,declaration,currency,amount,basePrice,importReference,shipping,shippingCurrency,shippingEstimated,foundShipping,weight,weightBasis,weightOrigin,country,otherCountry,category,variant,variants,selectedColor,selectedSize,image,images,colorwayImages,showSourceForm,note,sourceCheckStatus,importedAt,sourceExpiresAt,atlasLocks,picked,manualQuantity,comment,previewSpeed]);
  const [sizeFormat,setSizeFormat]=useState<"us"|"uk"|"eu"|"cm">("us");
  const variantColors = useMemo(() => [...new Set(variants.map(item => item.color).filter((value): value is string => Boolean(value)))], [variants]);
  const currentCatalogSeed=seedFor(url);
  const catalogProductFlow=Boolean(currentCatalogSeed || (dealSeed && url===requestedUrl));
  // Incomplete merchant/catalog responses must never leave an empty read-only price.
  const catalogPriceLocked=catalogProductFlow && Boolean(catalogLinkPrice(currentCatalogSeed) || dealSeed);
  const catalogCountryLocked=catalogProductFlow && Boolean(dealSeed || (currentCatalogSeed?.country && countries.includes(canonicalCountry(currentCatalogSeed.country)) && canonicalCountry(currentCatalogSeed.country)!=='Другая страна'));
  const variantsForColor = useMemo(() => selectedColor ? variants.filter(item => item.color === selectedColor) : variantColors.length===1 ? variants.filter(item => item.color === variantColors[0]) : variantColors.length ? [] : variants, [variants,selectedColor,variantColors]);
  const complexVariants=variantsForColor.some(v=>(v.options??[]).some(o=>!/colou?r|shade/i.test(o.name)&&o.name!==v.sizeLabel&&!(o.value===v.size&&/size/i.test(o.name))&&!(v.sizeAlternates??[]).some(a=>a.value===o.value)&&new Set(variantsForColor.flatMap(option=>(option.options??[]).filter(axis=>axis.name===o.name).map(axis=>axis.value))).size>1))||new Set(variantsForColor.map(v=>`${v.color??''}|${v.size??''}`)).size<variantsForColor.length;
  const graphicsGroups = variants.some(item => item.color && item.options?.some(option => option.name === 'Graphics' && option.value === item.color));
  const orderableConfigurations = graphicsGroups ? variantsForColor.filter(isOrderableVariant) : [];
  const configDetails = graphicsGroups ? ['Processor', 'RAM', 'Screen'].flatMap(axis => {
    const values = new Set(orderableConfigurations.map(item => item.options?.find(option => option.name === axis)?.value));
    const value = [...values][0];
    return values.size === 1 && value ? [{axis, value: axis === 'Processor' ? displayProcessorName(value) : value}] : [];
  }) : [];
  const configSpecs = configDetails.length > 0 && <dl className="lo-config-details">{configDetails.map(({axis,value}) =>
    <div key={axis}><dt>{tx(...axisLabel(axis))}</dt><dd>{value}</dd></div>)}</dl>;
  // Sold-out sizes stay in the grid, struck out (one standard with the axis picker, 2 November 2026); a long run of sizes
  // leaves them out instead of a wall of struck chips.
  const variantSizes = useMemo(() => {
    const all = [...new Set(variantsForColor.map(item => item.size).filter((value): value is string => Boolean(value)))].sort(compareSizes);
    const open = new Set(variantsForColor.filter(isOrderableVariant).map(item => item.size));
    return all.length > hideClosedFrom ? all.filter(size => open.has(size)) : all;
  }, [variantsForColor]);
  const nikeSizeSystem = variantsForColor.some(item => item.sizeLabel === 'Nike US women')
    ? 'women' as const
    : variantsForColor.some(item => item.sizeLabel === 'Nike US men') ? 'men' as const
      : inferNikeFootwearSizeSystem({sourceUrl:source,currency,category,title:name});
  const adidasSizes=variantsForColor.some(v=>/US/i.test(v.sizeLabel??"")&&adidasMenSize(brand,name,v.size??""));
  // Nike sizes switch between US, UK, EU and CM/JP by Nike's own chart, like adidas (owner, 12 October 2026).
  // With the US / EU / UK / CM switch above the sizes, a tile shows the number only ("9.5", not "US 9.5"); the format
  // stays for screen readers (29 October 2026).
  const sizeTileText=(text:string)=>{const match=(adidasSizes||nikeSizeSystem)?/^(US|EU|UK|CM) (.+)$/.exec(text):tilePrefix?/^(US|EU|UK) (.+)$/.exec(text):null;return match?<><span className="sr-only">{match[1]} </span>{match[2]}</>:text;};
  // The tile's visible text as a string, for the column width (29.11.2026: a chip shows its whole label).
  const sizeTileLabel=(text:string)=>(adidasSizes||nikeSizeSystem)?text.replace(/^(US|EU|UK|CM) /,""):withoutSizePrefix(text,tilePrefix);
  const nikeSizeIn=(size:string)=>{const row=nikeSizeSystem?findNikeFootwearSizeRow(nikeSizeSystem,size):undefined;return !row?`US ${size}`:sizeFormat==='cm'?`CM ${row.cmLabel}`:`${sizeFormat.toUpperCase()} ${row[sizeFormat]}`;};
  const sizeDisplay=(size:string)=>{if(nikeSizeSystem)return nikeSizeIn(size);const alternate=variantsForColor.find(v=>v.size===size)?.sizeAlternates?.find(v=>v.system.toLowerCase()===sizeFormat);if(alternate)return `${sizeFormat.toUpperCase()} ${alternate.value}`;return adidasSizes?`${sizeFormat.toUpperCase()} ${adidasMenSize(brand,name,size)?.[sizeFormat]??size}`:size;};
  // Every size of one system ("US 6", "US 6.5", "US 10.5") without the format switch: "US" once in the heading, numbers on the tiles.
  const tilePrefix=adidasSizes||nikeSizeSystem?undefined:commonSizePrefix(variantSizes.map(sizeDisplay));
  // Importers keep the store's axis name, some in Russian ("Размер", "Объём"): shown in the page language; a store's own
  // name ("Waist", "US") stays as the store wrote it.
  const localSizeLabel = (label: string) => {
    const key = label.replace(/\s+/g, " ").trim().toLowerCase();
    return key === "размер" || key === "size" ? tx("Размер", "O‘lcham", "Size")
      : key === "size us" ? tx("Размер · US", "O‘lcham · US", "Size · US")
      : key === "объём" || key === "объем" ? tx("Объём", "Hajm", "Volume")
      : key === "вариант" ? tx("Вариант", "Variant", "Option")
      : key === "band / cup" ? tx("Обхват / чашка", "Aylana / chashka", "Band / cup")
      : tx(...axisLabel(label));
  };
  const nikeSizeRows = nikeSizeSystem ? getNikeFootwearSizeRows(nikeSizeSystem, variantSizes) : [];
  const selectedNikeSize = nikeSizeSystem && selectedSize ? findNikeFootwearSizeRow(nikeSizeSystem, selectedSize) : undefined;
  const variantSizeLabel = nikeSizeSystem
    ? nikeSizeSystem === 'women'
      ? tx('Размер · Nike, женские','O‘lcham · Nike, ayollar','Size · Nike women')
      : tx('Размер · Nike, мужские','O‘lcham · Nike, erkaklar','Size · Nike men')
    : [...new Set(variantsForColor.map(item => item.sizeLabel).filter((value): value is string => Boolean(value)).map(localSizeLabel))].join(' / ') || (lang==='ru'?'Размер / модель':isUzbek(lang)?uzText(lang, 'O‘lcham / model'):'Size / model');
  // The step is about sizes (not a volume or a model): its hint says "choose a size".
  const sizeLabels = variantsForColor.map(item => item.sizeLabel?.trim().toLowerCase()).filter(Boolean);
  const sizeStep = Boolean(nikeSizeSystem || adidasSizes || (sizeLabels.length && sizeLabels.every(label => label === 'размер' || label === 'size' || label === 'size us')));
  // The store's product price applies to options it lists without their own; only from a store check (locked there).
  const storeBasePrice=(sourceCheckStatus==='verified'&&atlasLocks?.price||sourceCheckStatus==='catalog')&&!unlocked.price?basePrice:undefined;
  function applyVariantChoice(item:ProductVariant|undefined,knownCurrency=true){
    if(!item){setVariant("");setSelectedSize("");return}
    setVariant(item.label);setSelectedColor(item.color??"");setSelectedSize(item.size??"");
    if(item.price!==undefined&&knownCurrency)setAmount(String(item.price));else if(priceLoadable(item))setAmount("");else if(storeBasePrice!==undefined)setAmount(String(storeBasePrice));else if(variants.some(value=>value.price!==undefined))setAmount("");
    const ownGallery=variantGallery(item,colorwayImages,source);
    if(ownGallery.length){setImages(ownGallery);setImage(ownGallery[0]);}
  }
  /** Toggle an option in the selection; the last one touched sets the price shown in the form. */
  function togglePick(item:ProductVariant){
    if(!isOrderableVariant(item))return;
    setFormIssue("");
    setPicked(current=>{if(!manyMode)return current[item.label]&&Object.keys(current).length===1?current:{[item.label]:1};const next={...current};if(next[item.label])delete next[item.label];else next[item.label]=1;return next});
    applyVariantChoice(item);
    setAdded(null);setGoneOptions([]);setChoiceNote("");
  }
  /** A combination found by the axis picker: chosen like a tapped option; a choice left incomplete clears the single pick. */
  function chooseFromAxes(item:ProductVariant|undefined){
    if(item){
      if(manyMode&&picked[item.label]){applyVariantChoice(item);return}
      togglePick(item);return;
    }
    if(manyMode)return;
    setFormIssue("");setPicked({});applyVariantChoice(undefined);setAdded(null);
  }
  /** The options of one colour (or of the product): axes when the store named them, else one chip per option. */
  const optionPicker=(list:ProductVariant[])=>{
    if(!variantAxes(list).length)return <OptionChips format={sourceFormat} variants={list} picked={picked} k={k} onToggle={togglePick}/>;
    const last=list.find(item=>item.label===variant);
    return <AxisPicker key={selectedColor||"all"} variants={list} chosen={last&&(manyMode||picked[last.label])?last:undefined} k={k} tx={tx} format={sourceFormat} onChoose={chooseFromAxes}/>;
  };
  function setPickQuantity(label:string,quantity:number){
    setFormIssue("");
    setPicked(current=>({...current,[label]:quantity}));

  }
  // The option being looked at (or already chosen) has no price on this page but has its own store page: load it,
  // and take its price, stock and sizes into the options on screen. One page at a time, each once per link.
  useEffect(()=>{
    if(!source||checking||optionPricing.length)return;
    const browsed=variants.find(item=>item.label===variant)??(selectedColor&&selectedSize?variants.find(item=>item.color===selectedColor&&item.size===selectedSize):undefined);
    const ofColor=selectedColor?variants.filter(item=>item.color===selectedColor):[];
    const target=[browsed,...Object.keys(picked).map(label=>variants.find(item=>item.label===label)),!ofColor.some(item=>item.price!==undefined)?ofColor[0]:undefined]
      .find(item=>priceLoadable(item,source)&&!optionLoads.current.has(item!.sourceUrl!));
    if(!target?.sourceUrl)return;
    const url=target.sourceUrl,seq=loadSeq.current;
    const checkedAsin=/^https:\/\/www\.amazon\.com\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/.exec(url)?.[1];
    const controller=new AbortController();
    optionController.current=controller;
    optionLoads.current.add(url);setOptionPricing([url]);
    void (async()=>{
      try{
        const response=await requestImport({url},{signal:controller.signal,maxWaitMs:30_000});
        if(seq!==loadSeq.current)return;
        const data=response.ok?await response.json() as {currency?:string;variants?:ProductVariant[]}:undefined;
        if(seq!==loadSeq.current)return;
        if(data&&Array.isArray(data.variants)&&(!data.currency||data.currency===currency))setVariants(current=>mergeLoadedVariants(current,data.variants!,{checkedId:checkedAsin}));
      }catch{/* The option stays without a price: the add button says so. */}
      finally{
        if(optionController.current===controller)optionController.current=null;
        if(seq===loadSeq.current)setOptionPricing([]);
      }
    })();
  },[source,checking,variants,variant,selectedColor,selectedSize,picked,optionPricing.length,currency]);
  function selectColorway(color:string){
    setFormIssue("");
    const choices=variants.filter(item=>item.color===color);
    const orderableChoices=choices.filter(isOrderableVariant);
    const first=orderableChoices[0]??choices[0];
    const single=orderableChoices.length===1&&!choices.some(item=>item.size)?orderableChoices[0]:undefined;
    // The chosen color tapped again picks its only option back (after "add to cart" or removing it from the list).
    if(color===selectedColor){
      if(single&&!picked[single.label]){applyVariantChoice(single);setPicked(current=>manyMode?{...current,[single.label]:1}:{[single.label]:1})}
      return;
    }
    const nextImages=variantGallery(first,colorwayImages,source);
    setSelectedColor(color);setSelectedSize('');setVariant('');
    setImages(nextImages);
    setImage(nextImages[0]??'');
    setAdded(null);setGoneOptions([]);setChoiceNote("");
    if(choices.some(item=>item.price!==undefined||priceLoadable(item)))setAmount('');
    if(single)applyVariantChoice(single);
    setPicked(current=>{
      if(single)return manyMode?{...current,[single.label]:current[single.label]??1}:{[single.label]:1};
      return manyMode?current:{};
    });
  }
  /** What the customer has chosen now, to apply again after a reload. */
  function currentChoices():DraftChoices{
    const choices:DraftChoices={picked,variant,selectedColor,selectedSize,manualQuantity,comment};
    if(!variants.length&&variant.trim())choices.manualOption={label:variant.trim(),quantity:manualQuantity};
    if((sourceCheckStatus==='failed'||sourceCheckStatus==='manual')&&!catalogProductFlow)choices.manual={name,currency,amount,shipping,shippingCurrency,shippingEstimated,weight,weightBasis,weightOrigin,country,otherCountry,category};
    return choices;
  }
  /** Options still sold keep their quantities (within stock); gone ones are named and never swapped for another option. */
  function applyChoices(saved:DraftChoices){
    let note="";
    if(variants.length){
      // An option typed while the store listed none is chosen again if the store now lists it by that name.
      let wanted=cleanPicks(saved.picked);
      const typed=saved.manualOption;
      if(!Object.keys(wanted).length&&typed){
        const match=variants.find(item=>item.label.trim().toLowerCase()===typed.label.toLowerCase());
        if(match)wanted={[match.label]:typed.quantity};else note=lc.choice.typed(`${typed.label} × ${typed.quantity}`);
      }
      const {picked:kept,missing}=keepPicks(wanted,variants);
      const labels=Object.keys(kept);
      if(labels.length){
        const lead=variants.find(item=>item.label===(kept[saved.variant]?saved.variant:labels[labels.length-1]));
        if(lead?.color&&lead.color!==selectedColor&&variantColors.includes(lead.color))selectColorway(lead.color);
        if(lead)applyVariantChoice(lead);
        setPicked(kept);
      }
      // The only option of a product is always the chosen one; with several, nothing is chosen for the customer.
      else if(missing.length&&variants.length>1){setPicked({});setVariant('');setSelectedSize('')}
      else if(!missing.length&&saved.selectedColor&&variantColors.includes(saved.selectedColor))selectColorway(saved.selectedColor);
      setGoneOptions(missing);
    }else{
      // The store did not answer this time: a typed option comes back as typed; one chosen option goes into the field
      // with its quantity; several are named for the customer instead of keeping one of them silently.
      const earlier=Object.entries(cleanPicks(saved.picked));
      if(saved.manualOption){setVariant(saved.manualOption.label);setManualQuantity(saved.manualOption.quantity)}
      else if(earlier.length===1){setVariant(earlier[0][0]);setManualQuantity(earlier[0][1])}
      else if(earlier.length>1){setVariant("");note=lc.choice.unanswered(earlier.map(([label,quantity])=>`${label} × ${quantity}`).join(", "))}
    }
    setChoiceNote(note);
    if(saved.comment)setComment(saved.comment);
    // What the customer typed comes back only while the store still gives nothing for it.
    const typed=saved.manual;
    if(typed&&(sourceCheckStatus==='failed'||sourceCheckStatus==='manual')){
      if(typed.name.trim())setName(typed.name);
      if(Number(typed.amount)>0){setAmount(typed.amount);if(currencies.includes(typed.currency))setCurrency(typed.currency)}
      if(typed.shipping!==''&&Number(typed.shipping)>=0){setShipping(typed.shipping);setShippingCurrency(typed.shippingCurrency);setShippingEstimated(typed.shippingEstimated)}
      if(validBoxedWeight(typed.weight)!==undefined){setWeight(typed.weight);setWeightBasis(typed.weightBasis);setWeightOrigin(typed.weightOrigin)}
      if(typed.country){setCountry(canonicalCountry(typed.country));setOtherCountry(typed.otherCountry)}
      if(typed.category)setCategory(canonicalCategory(typed.category));
    }

    setChoicesApplied(count=>count+1);
  }
  // After the product is (re)loaded — a stale draft, a price change, a guest add refused after sign-in — the customer's
  // choice comes back: the options the store still sells with their quantities, the comment and the delivery speed.
  useEffect(()=>{
    const wanted=reapply.current;
    if(!wanted||busy||!loadsDone)return;
    reapply.current=null;
    queueMicrotask(()=>applyChoices(wanted));
    // `applyChoices` reads the product just loaded; this runs once per finished load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loadsDone]);
  async function load(value = url, reuseRecent = false, scan?: ScanLine) {
    const link = orderLinkIn(value);
    if (!link) {
      setLinkError(invalidLinkText);
      setShowSourceForm(true);
      reapply.current=null;
      return;
    }
    const linkSeed=seedFor(link);
    const linkDealSeed=link===requestedUrl?dealSeed:undefined;
    const linkIsCatalogFlow=Boolean(linkSeed||linkDealSeed);
    const linkSeedPrice=catalogLinkPrice(linkSeed);
    const linkFallbackOptions:ProductVariant[]=linkSeed?catalogOrderVariants(linkSeed):linkDealSeed?communityFallbackOptions(linkDealSeed).map(item=>({...item,available:true})):[];
    const linkSeedImages=linkSeed?dedupeSafeImages([linkSeed.image,...(linkSeed.sourceImages??[])],linkSeed.sourceUrl??link):linkDealSeed?.image?[linkDealSeed.image]:[];
    const linkBoxedWeight=catalogLinkWeight(linkSeed)??(linkDealSeed?Math.max(.1,communityEstimatedWeight(linkDealSeed)-.5):undefined);
    cancelImport();
    const seq=loadSeq.current;
    const controller=new AbortController();
    importController.current=controller;
    const snapshot: {media?: NonNullable<Awaited<ReturnType<typeof readImportCachePreview>>>} = {};
    let freshSettled=false;
    setLinkError("");
    setUrl(link);
    setBusy(true);
    setSource(link);
    optionLoads.current.clear();
    setOptionPricing([]);
    setManualConfirmed(false);

    setSourceCheckStatus('checking');
    setAtlasLocks(null);setUnlocked({});setGoneOptions([]);setChoiceNote("");setBasePrice(undefined);setStoreSoldOut(false);
    setName(linkSeed?.name ?? linkDealSeed?.title ?? "");
    setBrand(linkSeed?.brand ?? linkDealSeed?.store ?? "");
    setDeclaration("");
    setAmount(linkSeedPrice ? String(linkSeedPrice.amount) : linkDealSeed ? String(linkDealSeed.price) : "");
    setImportReference(undefined);
    setCurrency(linkSeedPrice?.currency ?? "USD");
    setShipping(String(linkSeed?.sourceShippingEstimated === false ? linkSeed.sourceShippingUsd ?? 0 : storeShippingEstimateUsd(linkSeed?.sourceShippingUsd)));
    setShippingCurrency("USD");
    setShippingEstimated(linkSeed?.sourceShippingEstimated ?? true);
    setImage(linkSeed?.image ?? linkDealSeed?.image ?? "");
    setImages(linkSeedImages);
    setColorwayImages(cleanColorwayGalleries(linkSeed?.sourceColorwayImages,linkSeed?.sourceUrl??link));
    setImportedAt(undefined);
    setSourceExpiresAt(undefined);
    setWeight(linkBoxedWeight ? String(linkBoxedWeight) : "");
    const inferredCountry = linkSeed?.country ?? inferStorefrontCountry(link, linkSeed?.sourceCurrency);
    setCountry(canonicalCountry(inferredCountry ?? "Другая страна"));
    setOtherCountry("");
    setCategory(canonicalCategory(linkSeed?.category ?? (linkDealSeed ? communityProductCategory(linkDealSeed) : "Другое")));
    setVariant(linkFallbackOptions.length === 1 ? linkFallbackOptions[0].label : "");
    setVariants(linkFallbackOptions);
    setPicked(linkFallbackOptions.length === 1 ? { [linkFallbackOptions[0].label]: 1 } : {});
    setManualQuantity(1);
    setAdded(null);
    setSelectedColor("");
    setSelectedSize("");
    setNote(linkDealSeed ? tx(`Цена и фото сохранены из подборки на ${linkDealSeed.observedOn}. Atlas сверяет их с магазином.`, `Narx va surat ${linkDealSeed.observedOn} sanadagi to‘plamdan olingan. Atlas ularni do‘kon bilan solishtiradi.`, `Price and photo saved from the selection on ${linkDealSeed.observedOn}. Atlas checks them with the store.`) : linkSeed ? tx(`Товар из каталога ${linkSeed.store}. Atlas сверит цену и вариант с магазином.`, `${linkSeed.store} katalogidagi tovar. Atlas narx va variantni do‘kon bilan solishtiradi.`, `Item from the ${linkSeed.store} catalog. Atlas checks the price and option with the store.`) : "");
    setFoundShipping(null);
    setImportProblem(null);
    if (!linkSeed && !linkDealSeed) {
      void readImportCachePreview(link, undefined, controller.signal).then(preview => {
        if (!preview || freshSettled || seq !== loadSeq.current) return;
        const previewImages=dedupeSafeImages(preview.images,link);
        snapshot.media={...preview,images:previewImages};
        setName(preview.title ?? "");
        setBrand(preview.brand ?? "");
        setImage(previewImages[0] ?? "");
        setImages(previewImages);
      });
    }
    let errorMessage=tx("Не удалось загрузить товар. Повторите попытку.", "Tovarni yuklab bo‘lmadi. Qayta urinib ko‘ring.", "Couldn’t load the item. Try again.");
    try {
      // The first open may consume a just-finished check for this exact link. An explicit retry always checks again.
      // Walmart may answer "still collecting" (202): the page says so and asks again by itself.
      const response = await requestImport({ url: link, fresh: true, ...(reuseRecent ? {reuseRecent: true} : {}) }, {
        signal: controller.signal,
        onPending: (pending) => { if (seq === loadSeq.current && pending.message) setNote(pending.message); },
      });
      freshSettled=true;
      if (seq !== loadSeq.current || response.status === 202) return;
      const data: Extracted & {
        error?: string;
        manualEntryAvailable?: boolean;
        /** A store Atlas does not read: the customer enters the details (lib/importer/stores.ts manualEntryStoreRoots). */
        manualStore?: boolean;
        /** The owner was told about this attempt (lib/market/import-monitor.ts); the form says so. */
        monitored?: boolean;
        /** A missing listing or a known landing page that needs a different URL. */
        errorKind?: 'link' | 'product-page-required';
        /** The store could not answer: the customer fills the form in and orders by hand, as for a store Atlas never reads. */
        orderByHand?: boolean;
        /** A store outside the list whose page was read once: «магазин не проверен Atlas» (lib/importer/any-store.ts). */
        unverifiedStore?: boolean;
        fetchedAt?: number;
        expiresAt?: number;
        cached?: boolean;
      } = await response.json();
      if (seq !== loadSeq.current) return;
      if (!response.ok && data.errorKind === 'product-page-required') {
        setSource("");
        setSourceCheckStatus("idle");
        setNote("");
        setLinkError(importProductPageRequired(lang));
        setShowSourceForm(true);
        reapply.current = null;
        return;
      }
      if (!response.ok && data.manualEntryAvailable) {
        const media = data.errorKind === 'link' ? undefined : snapshot.media;
        const partialImages=dedupeSafeImages([data.image,...(data.images??[])].filter(Boolean) as string[],link);
        const allPartialGalleries=cleanColorwayGalleries(data.colorwayImages,data.sourceUrl??link);
        const partialGalleries=data.selectedVariantColor
          ? allPartialGalleries.filter(gallery=>gallery.color===data.selectedVariantColor)
          : allPartialGalleries;
        const partialCountry=canonicalCountry((linkIsCatalogFlow&&linkSeed?linkSeed.country??data.country??inferStorefrontCountry(link,data.currency):data.country??inferStorefrontCountry(link,data.currency))??"Другая страна");
        const partialCurrency=currencies.includes(data.currency??"")?data.currency!:currencyForCountry(partialCountry);
        setSource(data.sourceUrl??link);
        setName(linkIsCatalogFlow&&linkSeed?linkSeed.name:data.title??linkSeed?.name??linkDealSeed?.title??media?.title??"");
        setBrand(data.brand??linkSeed?.brand??linkDealSeed?.store??media?.brand??new URL(link).hostname.replace(/^www\./,''));
        setImage(partialImages[0]??linkSeed?.image??linkDealSeed?.image??media?.images[0]??"");
        setImages(partialImages.length?partialImages:(media?.images??linkSeedImages));
        setColorwayImages(partialGalleries);
        setImportReference(typeof data.referencePrice==='number'?data.referencePrice:undefined);
        if(data.price!==undefined&&currencies.includes(data.currency??"")){setAmount(String(data.price));setCurrency(data.currency!)}
        else if(linkSeedPrice){setAmount(String(linkSeedPrice.amount));setCurrency(linkSeedPrice.currency)}
        else if(linkDealSeed){setAmount(String(linkDealSeed.price));setCurrency("USD")}
        else {setAmount("");setCurrency(currencies.includes(partialCurrency??"")?partialCurrency!:"USD")}
        const partialCategory=canonicalCategory(linkIsCatalogFlow&&linkSeed?linkSeed.category:data.category??linkSeed?.category??inferProductCategory(data.title??"",data.brand??""));
        setCategory(partialCategory);
        const receivedPartialVariants=data.variants?.length?data.variants:linkFallbackOptions;
        const partialVariants=variantsForSourceColor(receivedPartialVariants,data.selectedVariantColor,data.sourceUrl??link,data.variantScope);
        const partialSelected=partialVariants.find(item=>item.id&&(item.id===data.selectedVariantId||item.id===data.sku));
        setVariants(partialVariants.filter(isOrderableVariant));
        setStoreSoldOut(Boolean(data.variants?.length)&&optionStock(partialVariants)==='sold-out');
        setVariant(partialSelected?.label??(partialVariants.length===1?partialVariants[0].label:""));
        setPicked(partialVariants.length===1?{[partialVariants[0].label]:1}:{});
        const partialColor=selectedImportedColor(data,partialVariants,partialGalleries);
        setSelectedColor(partialColor);setSelectedSize(partialSelected?.size??"");
        const partialGallery=partialGalleries.find(gallery=>gallery.color===partialColor);
        if(partialGallery){setImages(partialGallery.images);setImage(partialGallery.images[0]);}
        setCountry(partialCountry);
        if(linkIsCatalogFlow&&linkSeed){setWeight(String(linkBoxedWeight));setWeightBasis('catalog')}
        else{
          const stated=data.weightKind==='shipping'?validBoxedWeight(data.boxedWeight):undefined;
          const estimate=estimateBoxedWeight(partialCategory,data.title??'');
          setWeight(String(stated??estimate.kg));setWeightBasis(stated!==undefined?'store':estimate.basis==='title'?'title':'estimate');
        }
        // A store Atlas does not read at all opens the form for the customer's own entry; anything else is a failed check.
        const manualStore=data.manualStore===true;
        // A store that could not answer opens the same hand-filled form (owner, 30.10.2026), so the order is not lost.
        const byHand=manualStore||data.orderByHand===true;
        setSourceCheckStatus(byHand?'manual':'failed');
        // A store outside the list read once for this form (lib/importer/any-store.ts): it says so, the price stays to confirm.
        setNote(data.unverifiedStore===true&&typeof data.error==="string"?data.error:manualStore?"":tx("Автоматически получены не все данные. Проверьте цену и вариант.","Ma’lumotlarning hammasi avtomatik olinmadi. Narx va variantni tekshiring.","Some details were not available automatically. Review the price and option."));
        // When the owner was told, the customer hears that too; a store Atlas reads keeps its retry button.
        if(!manualStore)setImportProblem({text:data.errorKind==='link'?data.error:undefined,known:data.monitored===true,retry:byHand});
        else if(data.monitored)setImportProblem({known:true});
        if(byHand && scan && !linkIsCatalogFlow && data.errorKind!=='link'){
          if(!data.title)setName(scan.name);
          if(data.price===undefined&&currencies.includes(scan.currency)){setAmount(scan.amount.replace(',','.'));setCurrency(scan.currency)}
          setManualQuantity(Math.min(10,Number(scan.qty)));
        }
        if(byHand)setDataOpen(true);
        setShowSourceForm(false);
        return;
      }
      if (!response.ok) {
        errorMessage=typeof data.error==='string'?data.error:errorMessage;
        if (data.errorKind === 'link') snapshot.media=undefined;
        throw Error(errorMessage);
      }
      if (typeof data.sourceUrl !== 'string' || !orderLinkIn(data.sourceUrl) || !Array.isArray(data.warnings)) throw Error(errorMessage);
      setSource(data.sourceUrl);
      const loadedName=linkIsCatalogFlow&&linkSeed?linkSeed.name:data.title??linkSeed?.name??linkDealSeed?.title??"";
      setName(loadedName||snapshot.media?.title||"");
      setBrand(data.brand ?? linkSeed?.brand ?? linkDealSeed?.store ?? snapshot.media?.brand ?? new URL(data.sourceUrl).hostname);
      const importedImages=dedupeSafeImages([data.image,...(data.images??[])].filter(Boolean) as string[],data.sourceUrl);
      const displayImages=importedImages.length?importedImages:(snapshot.media?.images??linkSeedImages);
      setImage(displayImages[0]??"");
      setImages(displayImages);
      const allImportedColorwayGalleries=cleanColorwayGalleries(data.colorwayImages,data.sourceUrl);
      const importedColorwayGalleries=variantsForSourceColor(allImportedColorwayGalleries,data.selectedVariantColor,data.sourceUrl,data.variantScope);
      setColorwayImages(importedColorwayGalleries);
      const nextCategory = linkIsCatalogFlow&&linkSeed
        ? canonicalCategory(linkSeed.category)
        : canonicalCategory(data.category ?? linkSeed?.category ?? inferProductCategory(data.title ?? "", data.brand ?? ""));
      setCategory(nextCategory);
      setDeclaration(data.declarationDescription ?? "");
      setCurrency(
        currencies.includes(data.currency ?? "") ? data.currency! : "USD",
      );
      const knownCurrency = currencies.includes(data.currency ?? "");
      setImportReference(typeof data.referencePrice === "number" ? data.referencePrice : undefined);
      if (data.price !== undefined && knownCurrency) setAmount(String(data.price));
      else if (linkSeedPrice) {setAmount(String(linkSeedPrice.amount));setCurrency(linkSeedPrice.currency)}
      else if (linkDealSeed) setAmount(String(linkDealSeed.price));
      const receivedVariants = data.variants ?? [];
      if(scan&&!receivedVariants.length&&!linkFallbackOptions.length)setManualQuantity(Math.min(10,Number(scan.qty)));
      const allImportedVariants = hasSelectableDimensions(linkFallbackOptions) && !hasSelectableDimensions(receivedVariants)
        ? linkFallbackOptions
        : receivedVariants.length
          ? receivedVariants
          : linkFallbackOptions;
      const hasFreshOptions = allImportedVariants === receivedVariants;
      const importedVariants = variantsForSourceColor(allImportedVariants,data.selectedVariantColor,data.sourceUrl,data.variantScope);
      const safeVariants = knownCurrency ? importedVariants : importedVariants.map(item => ({...item, price: undefined}));
      
      const selectableVariants=safeVariants.filter(isOrderableVariant).filter(item=>{const value=item.price??(data.variantScope==='group'?undefined:data.price);return typeof value==='number'&&Number.isFinite(value)&&value>0||knownCurrency&&priceLoadable(item,data.sourceUrl);});
      setVariants(selectableVariants);
      // Every option the store lists at this link is sold out: said as such, not as a price still to come.
      setStoreSoldOut(hasFreshOptions&&optionStock(safeVariants)==='sold-out');
      const sourceParams = new URL(data.sourceUrl).searchParams;
      const selectedIds = [data.selectedVariantId, data.sku, sourceParams.get('variant'), sourceParams.get('var')].filter((value): value is string => Boolean(value));
      const selectedVariant = selectableVariants.find(item => item.id && selectedIds.includes(item.id))
        ?? (selectableVariants.length === 1 ? selectableVariants[0] : undefined);
      const selectedColorForLink=(selectedVariant&&withOptionAxes(selectableVariants).find(item=>item.label===selectedVariant.label)?.color)||selectedImportedColor(data,withOptionAxes(selectableVariants),importedColorwayGalleries);
      setSelectedColor(selectedColorForLink);
      const selectedColorGallery=importedColorwayGalleries.find(gallery=>gallery.color===selectedColorForLink);
      if(selectedColorGallery){
        setImages(selectedColorGallery.images);
        if(!selectedVariant?.image)setImage(selectedColorGallery.images[0]);
      }
      setPicked(selectedVariant ? { [selectedVariant.label]: 1 } : {});
      if (selectedVariant) {
        setVariant(selectedVariant.label);
        setSelectedSize(selectedVariant.size??"");
        if (selectedVariant.price !== undefined && knownCurrency) setAmount(String(selectedVariant.price));
        if (selectedVariant.image) setImage(selectedVariant.image);
      }
      const nextCountry = canonicalCountry((linkIsCatalogFlow&&linkSeed?linkSeed.country??data.country??inferStorefrontCountry(data.sourceUrl,data.currency):data.country??inferStorefrontCountry(data.sourceUrl,data.currency)) ?? "Другая страна");
      setCountry(nextCountry);
      if ((!data.currency || !currencies.includes(data.currency)) && !linkSeedPrice)
        setCurrency(currencyForCountry(nextCountry) ?? "USD");
      const importedWeight=validBoxedWeight(data.boxedWeight);
      // Only a shipping weight is "with packaging"; a bare product weight is a floor for the estimate.
      const statedWeight=data.weightKind==='shipping'?importedWeight:undefined;
      const titleEstimate=estimateBoxedWeight(nextCategory,data.title??'');
      const estimateKg=Math.max(titleEstimate.kg,importedWeight??0);
      setWeight(String(linkIsCatalogFlow&&linkSeed?linkBoxedWeight:statedWeight ?? linkBoxedWeight ?? estimateKg));
      setWeightBasis(linkIsCatalogFlow&&linkSeed?'catalog':statedWeight!==undefined?'store':linkBoxedWeight!==undefined?'catalog':titleEstimate.basis==='title'?'title':'estimate');
      setWeightOrigin(
        linkIsCatalogFlow&&linkSeed
          ? tx("Вес задан Atlas для карточки каталога","Vazn Atlas katalog kartochkasi uchun belgilagan","Weight set by Atlas for this catalog item")
          : importedWeight
          ? data.weightKind === "shipping"
            ? tx("Вес отправления со страницы","Sahifadagi jo‘natma og‘irligi","Shipping weight from page")
            : tx("Вес товара со страницы — коробку нужно проверить","Sahifadagi tovar og‘irligi — qutini tekshirish kerak","Product weight from page; verify the box")
          : fallbackBoxedWeight
            ? tx("Оценка Atlas; склад взвесит посылку","Atlas bahosi; ombor jo‘natmani tortadi","Atlas estimate; the warehouse weighs the parcel")
            : tx("Оценка Atlas по категории","Kategoriya bo‘yicha Atlas bahosi","Atlas estimate by category"),
      );
      setImportedAt(data.fetchedAt ?? Date.now());
      setSourceExpiresAt(data.expiresAt);
      const productPriceKnown=typeof data.price==='number'&&Number.isFinite(data.price)&&data.price>0;
      const sourceHasPrice=hasFreshOptions&&knownCurrency&&Boolean(selectableVariants.length)&&(productPriceKnown||selectableVariants.some(v=>typeof v.price==='number'&&v.price>0));
      setSourceCheckStatus(sourceHasPrice?'verified':'failed');
      // What Atlas got from the store is locked on the page, the price and its currency always: each option costs its own
      // price or, without one, the product price, exactly as the server checks it (lib/importer/verify.ts).
      setBasePrice(sourceHasPrice&&productPriceKnown?data.price:undefined);
      setAtlasLocks(sourceHasPrice?{name:Boolean(loadedName.trim()),price:true,shipping:true,country:nextCountry!=="Другая страна",category:true,weight:true}:null);
      setShowSourceForm(false);
      // Shipping may depend on destination/session; require explicit confirmation even if found.
      if (!linkIsCatalogFlow&&data.shipping !== undefined) {
        const foundCurrency = data.shippingCurrency ?? data.currency ?? "";
        setFoundShipping({
          amount: data.shipping,
          currency: foundCurrency,
          destination: data.shippingDestination,
        });
        if (currencies.includes(foundCurrency)) {
          setShipping(String(data.shipping));
          setShippingCurrency(foundCurrency);
          setShippingEstimated(false);
        }
      }
      const shippingMessage =
        !linkIsCatalogFlow&&data.shipping !== undefined
          ? tx("На странице указана доставка ", "Sahifada yetkazish ", "The page lists shipping of ") +
            data.shipping +
            " " +
            (data.shippingCurrency ?? "") +
            (data.shippingDestination
              ? tx(" для ", " uchun ", " for ") + data.shippingDestination
              : "") +
            tx(". Это доставка от магазина до склада Atlas.", ". Bu do‘kondan Atlas omborigacha yetkazish.", ". This is store-to-Atlas warehouse shipping.")
          : "";
      setNote(
        [
          data.title
            ? tx("Название и доступные данные загружены.", "Nom va mavjud ma’lumotlar yuklandi.", "Name and available data loaded.")
            : tx("Не все данные опубликованы.", "Barcha ma’lumotlar e’lon qilinmagan.", "Some data is not published."),
          data.cached ? tx("Использованы недавно проверенные данные.", "Yaqinda tekshirilgan ma’lumotlar ishlatildi.", "Recently checked data was used.") : "",
          ...data.warnings,
          !sourceHasPrice?tx("Цена или вариант пока не получены. Повторите автоматическую загрузку позже.","Narx yoki variant hozircha olinmadi. Avtomatik yuklashni keyinroq takrorlang.","Price or option is not available yet. Retry automatic import later."):"",
          selectableVariants.length<safeVariants.length?tx("Варианты без подтверждённых цены и наличия не показаны.","Narxi yoki mavjudligi tasdiqlanmagan variantlar ko‘rsatilmaydi.","Options without a confirmed price and availability are not shown."):"",
          shippingMessage,
          data.currency && !currencies.includes(data.currency)
             ? tx("Валюта ", "Valyuta ", "Currency ") +
               data.currency +
               tx(" не поддерживается: укажите эквивалент в поддерживаемой валюте.", " qo‘llanmaydi: qo‘llab-quvvatlanadigan valyutada ekvivalent kiriting.", " is not supported: enter an equivalent in a supported currency.")
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch {
      freshSettled=true;
      if (seq !== loadSeq.current) return;
      const media = snapshot.media;
      setNote(errorMessage);
      setSource(link);
      setName(linkSeed?.name??linkDealSeed?.title??media?.title??"");
      setBrand(linkSeed?.brand??linkDealSeed?.store??media?.brand??new URL(link).hostname.replace(/^www\./,''));
      setImage(linkSeed?.image??linkDealSeed?.image??media?.images[0]??"");
      setImages(media?.images??linkSeedImages);
      setAmount(linkSeedPrice?String(linkSeedPrice.amount):linkDealSeed?String(linkDealSeed.price):"");
      setCurrency(linkSeedPrice?.currency??"USD");
      setShipping(String(linkSeed?.sourceShippingEstimated === false ? linkSeed.sourceShippingUsd ?? 0 : storeShippingEstimateUsd(linkSeed?.sourceShippingUsd)));setShippingCurrency("USD");setShippingEstimated(linkSeed?.sourceShippingEstimated??true);
      setVariants(linkFallbackOptions);
      setColorwayImages([]);
      setVariant(linkFallbackOptions.length===1?linkFallbackOptions[0].label:"");
      setPicked(linkFallbackOptions.length===1?{[linkFallbackOptions[0].label]:1}:{});
      setWeight(String(linkBoxedWeight ?? estimatedBoxedWeight(category)));
      setWeightBasis(linkBoxedWeight!==undefined?'catalog':'estimate');
      setWeightOrigin(linkIsCatalogFlow&&linkSeed?tx("Вес задан Atlas для карточки каталога","Vazn Atlas katalog kartochkasi uchun belgilagan","Weight set by Atlas for this catalog item"):linkBoxedWeight ? tx("Оценка Atlas; склад взвесит посылку","Atlas bahosi; ombor jo‘natmani tortadi","Atlas estimate; the warehouse weighs the parcel") : tx("Оценка Atlas по категории","Kategoriya bo‘yicha Atlas bahosi","Atlas estimate by category"));
      if (scan && !linkIsCatalogFlow) {
        setName(scan.name);
        if(currencies.includes(scan.currency)){setAmount(scan.amount.replace(',','.'));setCurrency(scan.currency)}
        setManualQuantity(Math.min(10, Number(scan.qty)));
      }
      setSourceCheckStatus('failed');
      setShowSourceForm(false);
    } finally {
      freshSettled=true;
      if (importController.current === controller) importController.current=null;
      controller.abort();
      if (seq === loadSeq.current) {
        setBusy(false);
        setLoadsDone(count=>count+1);
      }
    }
  }
  function stopChecking() {
    cancelImport();
    setBusy(false);
    setOptionPricing([]);
  }
  function changeLinkInput(value: string) {
    replacementAttempt.current += 1;
    resumeEditedLink.current = "";
    stopChecking();
    automaticallyLoaded.current = autoLoadKey;
    setAutoLoadStarted(autoLoadKey);
    forgetLastDraft(browserStorage());
    setAdded(null); setResumedFrom(""); setFormIssue(""); setLinkError(""); setUrl(value); setSource("");
    setSourceCheckStatus("idle"); setNote(""); setImportProblem(null); setShowSourceForm(true);
  }
  /** A link typed in the form becomes the page address (?url=…), so back, forward and reload keep it; a new link starts clean. */
  function openLink(value = url) {
    replacementAttempt.current += 1;
    const link = orderLinkIn(value);
    // Words instead of a link («кроссовки nike»): say what a link is, and offer the store and the catalog under it.
    if (!link) { const typed = value.trim(); setLinkError(typed && !looksLikeLink(typed) ? wordsNotLink(lang) : invalidLinkText); setShowSourceForm(true); return; }
    resumeEditedLink.current = "";
    setLinkError("");
    setUrl(link);
    if (link === requestedUrl) { void load(link); return; }
    stopChecking();
    forgetLastDraft(browserStorage());
    removeDraft(browserStorage(), draftKeyFor({ pageUrl: link }));
    setAdded(null); setResumedFrom(""); setFormIssue(""); setSource("");
    setName(""); setBrand(""); setImage(""); setImages([]); setColorwayImages([]);
    setSourceCheckStatus("idle"); setNote(""); setImportProblem(null);
    // The address change loads it, even when the same link was open before "Next item".
    automaticallyLoaded.current = null;
    window.history.replaceState(window.history.state, "", draftAddress({ pageUrl: link }, window.location.search));
  }
  /** "Изменить ссылку": an empty field for the new link. The product stays below until another link is opened; Esc goes back. */
  function editLink() {
    replacementAttempt.current += 1;
    if (checking) {
      resumeEditedLink.current = requestedUrl || source;
      stopChecking();
      automaticallyLoaded.current = autoLoadKey;
      setAutoLoadStarted(autoLoadKey);
      setSource(""); setSourceCheckStatus("idle"); setNote(""); setImportProblem(null);
    }
    // Focused once the field is drawn: after the clipboard read a timer can fire before that.
    focusLinkField.current = true;
    setUrl(""); setLinkError(""); setShowSourceForm(true);
  }
  /** "Заменить ссылку": the link last copied replaces this one. The same link, no link or a refused clipboard open the empty field. */
  async function replaceLink() {
    const attempt = ++replacementAttempt.current;
    const address = window.location.href;
    const link = orderLinkIn(await readClipboardAfterTap());
    if (attempt !== replacementAttempt.current || window.location.href !== address) return;
    // The store may answer with its own address for the product, so the link that was opened counts as the same too.
    const opened = orderLinkIn(requestedUrl);
    if (!link || link === source || link === opened) { editLink(); return; }
    openLink(link);
  }
  /** "Next item" and "Start with a new link": an empty link form at /order-by-link that does not bring this draft back. */
  function startNewLink() {
    changeLinkInput("");
    automaticallyLoaded.current = null; setAutoLoadStarted("");
    window.history.replaceState(window.history.state, "", draftAddress({ pageUrl: "" }, window.location.search));
    window.setTimeout(() => document.getElementById("source-url")?.focus(), 0);
  }
  useEffect(() => {
    const loadKey=autoLoadKey;
    // After this page's saved draft was looked at: a fresh one is shown as it was, any other is reloaded with the choice.
    if (!requestedUrl || (catalogContextKey && linkCatalog?.key !== catalogContextKey) || draftDecidedFor !== draftKey || automaticallyLoaded.current === loadKey) return;
    setAutoLoadStarted(loadKey);
    // A catalog card shown from its stored data is not asked again on opening; an earlier choice from this device is
    // applied to its options at once (the effect above, on a finished "load").
    if(seedReady){
      automaticallyLoaded.current=loadKey;
      if(reapply.current)setLoadsDone(count=>count+1);
      return;
    }
    if(datedCatalog){automaticallyLoaded.current=loadKey;return}
    if(draftRestored.current&&draftCanSkipAutomaticLoad.current){
      automaticallyLoaded.current=loadKey;
      setShowSourceForm(false);
      return;
    }
    automaticallyLoaded.current = loadKey;
    setUrl(requestedUrl);
    setShowSourceForm(false);
    void load(requestedUrl, true);
    // `load` intentionally reads the current form state; this effect runs once per requested product.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedUrl, catalogContextKey, linkCatalog?.key, draftDecidedFor, draftKey, seedReady, datedCatalog]);
  // The options the customer chose, with quantities: from the option buttons, or the typed option.
  const picks: [string, number][] = variants.length
    ? Object.entries(picked).filter(([label]) => variants.some(item => item.label === label && isOrderableVariant(item)))
    : variant.trim() ? [[variant.trim(), manualQuantity]] : [];
  const pickedVariant = (label: string) => variants.find(item => item.label === label);
  // An option whose price is still to be loaded from its own page never borrows another option's price.
  const priceOf = (label: string) => priceLoadable(pickedVariant(label)) ? NaN : pickedVariant(label)?.price ?? storeBasePrice ?? Number(amount);
  const units = picks.reduce((sum, [, quantity]) => sum + quantity, 0);
  // Priced exactly as the cart would price these lines on their own: one parcel, one store-delivery hold.
  // With the guarantee as the cart will have it: on for a new store parcel, as already chosen for one in the cart (29.11.2026).
  const previewServices = (product: Pick<CartItem["product"], "sourceUrl" | "country">) => {
    const sibling = currentCart.find(line => storeParcelKey(line) === storeParcelKey({ id: "preview", product }));
    return defaultCartServiceIds(pricing).filter(id => !sibling || (sibling.requestedServiceIds ?? []).includes(id));
  };
  const previewFor = (lines: [string, number][]): CartItem[] => {
    try {
      const boxed = validBoxedWeight(weight);
      if (boxed === undefined || !lines.length || !source) return [];
      const shippingUsd = shipping === "" ? 0 : toUsd(Number(shipping), shippingCurrency, pricing.rates);
      const dispatchCountry = country === "Другая страна" ? otherCountry.trim() : country;
      return repriceCart(lines.map(([label, quantity], index) => {
        const productUrl = variantSourceUrl(source, pickedVariant(label));
        return {
          id: `preview-${index}`,
          product: { id: productUrl + "#" + label, name: name || "item", brand: "", category, usd: toUsd(priceOf(label), currency, pricing.rates), weight: paddedWeight(boxed), image: "", variants: [label], sourceUrl: productUrl, country: dispatchCountry, sourceShippingUsd: shippingUsd, sourceShippingEstimated: shippingEstimated, boxedWeight: boxed },
          variant: label, quantity, requestedServiceIds: previewServices({ sourceUrl: productUrl, country: dispatchCountry }), deliverySpeed: previewSpeed, quote: {} as CartItem["quote"],
        };
      }), 0, pricing);
    } catch { return []; }
  };
  const previewItems = previewFor(picks);
  const previewSums = previewItems.length ? sumQuotes(previewItems.map(item => item.quote)) : null;
  const previewWeight = Math.round(previewItems.reduce((sum, item) => sum + item.quote.weight, 0) * 100) / 100;
  const shippingTyped = shipping !== "" && Number.isFinite(Number(shipping)) && Number(shipping) >= 0;
  const sendShipping = shippingTyped ? Number(shipping) : unknownStoreShippingUsd, sendShippingCurrency = shippingTyped ? shippingCurrency : "USD";
  const customsPreview = previewItems.length ? productCustomsPreview({ ...state, cart: currentCart }, pricing, previewItems) : null;
  const k = calcCopy[lang];
  const sourceHost = (() => { try { return source ? new URL(source).hostname.replace(/^www\./, "") : ""; } catch { return ""; } })();
  // The brand line as the catalog card writes it (lib/market/product-name.ts): no slug ("kylie-cosmetics"), no
  // marketplace taken for the maker, and the store named once when the brand is the store itself.
  const storeName = sourceHost ? storefrontLabel(sourceHost, lang) : "";
  const hostBrand = sourceHost ? brandForHost(sourceHost) : undefined;
  const brandShown = displayBrand(brand, storeName, hostBrand?.focus === "marketplace" ? hostBrand.name : undefined);
  // "men"/"women" leave the shown title and join the brand line as a label (owner, 2 November 2026).
  const departmentText = (() => { const text = kindLabel({ name, brand, facets: seed?.facets }, lang === "ru" || lang === "en" ? lang : "uz"); return lang === "oz" ? uzText(lang, text) : text; })();
  // Recased for display ("ADIDAS CRAZY LITE" → "Crazy Lite"); the stored name and the order keep the store's text.
  const color = mode === "catalog" ? singleCatalogColorLabel(product?.facets, lang) : undefined;
  const shownName = productTitle(name, brand, { color });
  const brandLine = [brandShown && brandShown !== storeName ? brandShown : "", storeName, departmentText].filter(Boolean).join(" · ");
  // The store plate before the brand line, as on the catalog card; the verified mark only for the brand's own store.
  const officialMark = sourceHost ? officialListing({ store: sourceHost, brand, sourceUrl: source || undefined, sourceVariants: variants.map((variant) => ({ ...variant, sellerId: variant.sellerId })) as Product["sourceVariants"] }, hostBrand) : undefined;
  // The brand's official store on a marketplace (adidas_official on eBay): the brand's plate with the check, and the
  // plain sentence "official adidas store on eBay" under it (owner, 2 November 2026: the card shows only the plate).
  const officialOnMarketplace = officialMark && hostBrand?.focus === "marketplace" ? officialMark : undefined;
  const plateBrand = (officialOnMarketplace ? brandForHost(officialOnMarketplace) : undefined) ?? hostBrand;
  const previewProduct: Product = {
    id: "preview",
    name: name || "Фото товара",
    brand: brandShown || storeName,
    category,
    usd: 1,
    weight: 1,
    image,
    sourceUrl: source || undefined,
    variants: [""],
  };
  const cc = cartCopy[lang];
  /**
   * The item went to the cart: the draft is done (before anything else is awaited) and what was added is no longer
   * chosen, so a new choice here holds only new options; the cart merges equal lines, so repeating it would add twice.
   */
  function finishAdd(lines: number, units: number, message = pd.added(units)) {
    markDraftDone(browserStorage(), draftKey);
    setAdded({ lines, units });
    setPicked(variants.length === 1 ? { [variants[0].label]: 1 } : {});
    setManualQuantity(1);
    if (!variants.length) setVariant("");
     setComment(""); setFormIssue(""); setGoneOptions([]); setChoiceNote(""); setResumedFrom("");
    // Added: the page stays, and the message leads on to checkout (redesign stage 5, 1 November 2026; until then the
    // page went straight to the cart).
    // The mini-cart card (app/cart-toast.tsx, 2 November 2026): the photo and what was added, one action to the cart.
    const first = picks[0] ? pickedVariant(picks[0][0]) : undefined;
    const detail = picks.length > 1 ? "" : first ? variantAxes(variants).map(axis => { const value = axisValue(first, axis.name); return !value ? "" : axis.kind === "color" ? describeSingleColorway(value).primary : axis.kind === "size" && value === first.size ? sizeDisplay(value) : value; }).filter(Boolean).join(" · ") || first.label : variant.trim();
    showCartAdded({ title: message, name: name.trim(), detail, image: first?.image || image || undefined, action: pd.checkout, close: tx("Закрыть", "Yopish", "Close"), onAction: () => router.push("/cart") });
  }
  // A guest's "add to cart" is sent once after sign-in, when this product is on screen again (app/pending-cart-add.ts).
  const pendingAdd = usePendingCartAdd(!checking && !adding && Boolean(source) && draftDecidedFor === draftKey, (result: PendingCartAddResult) => {
    if (result.pending.draftKey !== draftKey || !source) return;
    if (result.status === "added") {
      finishAdd(result.pending.lines, result.pending.units, lc.pending.added(result.pending.units) + (result.speedKept ? " " + lc.pending.speedKept : ""));
      return;
    }
    setFormIssue(result.status === "changed" ? lc.pending.changed : lc.pending.failed);
    // The store price moved while the customer was signing in: show the new one with their choice, never add it silently.
    if (result.status === "changed") { reapply.current = choicesFromAction(result.pending.action, result.pending.speed); void load(requestedUrl || source); }
  }, { draftKey });
  // A guest who changes the choice after asking to add it (back from the sign-in page) gets what is on screen after
  // signing in, not the older choice: the kept add for this product is dropped and the button keeps the new one.
  useEffect(() => { if (status === "guest") discardPendingCartAdd(browserStorage(), draftKey); }, [status, draftKey, picked, manualQuantity, variant, comment, previewSpeed]);
  const addBusy = adding || pendingAdd.sending;
  const isGuest = status === "guest";
  // A catalog item can be saved to favourites right here; a link outside the catalog has nothing to save.
  const favoriteId = currentCatalogSeed && ready && !isGuest ? currentCatalogSeed.id : "";
  const favoriteSaved = Boolean(favoriteId) && state.favorites.includes(favoriteId);
  // A guest's heart on a catalog card signs in first and then saves it, as on the catalog card (app/catalog-card.tsx):
  // back to the catalog with this card open, where app/catalog-view.tsx saves the remembered item.
  const guestFavoriteId = catalogMode && isGuest && currentCatalogSeed ? currentCatalogSeed.id : "";
  const dc = dealCopy(lang);
  async function toggleFavorite() {
    if (!favoriteId) return;
    // Optimistic: the heart changes at once and stays tappable (lib/market/optimistic.ts).
    await act({ type: "favorite", id: favoriteId });
  }
  // Units already in the cart, for the entry beside the order button (signed-in customers only).
  const cartUnits = ready && !isGuest ? state.cart.reduce((sum, line) => sum + line.quantity, 0) : 0;
  const cartLabel = tx("Корзина", "Savat", "Cart");
  // The store link at the top: domain and path, no tracking parameters; the full address opens on click.
  const sourceShort = (() => { try { const parsed = new URL(source || url); return parsed.hostname.replace(/^www\./, "") + (parsed.pathname === "/" ? "" : parsed.pathname); } catch { return sourceHost || url; } })();
  const weightNote = weightBasis === "store" ? k.weightStore : weightBasis === "catalog" ? k.weightCatalog : weightBasis === "customer" ? k.weightCustomer : weightBasis === "title" ? k.weightTitle : k.weightEstimate(displayCategoryName(category, lang));
  // Prices on the size buttons only when sizes of the chosen colour cost differently; the colour's price is shown above.
  const sizePricesDiffer = new Set(variantsForColor.filter(item => item.available && item.quantity !== 0).map(item => item.price).filter((value): value is number => value !== undefined)).size > 1;
  const countryText = country === "Другая страна" ? otherCountry.trim() || countryLabel(country, lang) : countryLabel(canonicalCountry(country), lang);
  // Store money is written one way on the whole page, as the catalog card writes it (app/catalog-card.tsx): dollars as
  // "$42" / "$15,99", other currencies by Intl without empty cents ("120 RON"); Uzbek writes numbers as Russian does.
  const moneyIn = (value: number, code: string) => { if (code === "USD") return formatPriceUsd(value, lang); try { return new Intl.NumberFormat(lang === "en" ? "en-US" : "ru-RU", { style: "currency", currency: code, minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value); } catch { return `${value} ${code}`; } };
  const sourceFormat = (value: number) => moneyIn(value, currency);
  const typedMoney = (value: string, code: string) => value.trim() !== "" && Number.isFinite(Number(value)) ? moneyIn(Number(value), code) : `${value} ${code}`;
  // The heading follows the colour/size being viewed. The quote below still totals all cart picks.
  const pickPrices = [...new Set(picks.map(([label]) => priceOf(label)).filter(value => value > 0))].sort((a, b) => a - b);
  const displayPrices=variantDisplayPrices(complexVariants&&variants.find(v=>v.label===variant)?variants.filter(v=>v.label===variant):variants,selectedColor,selectedSize);
  // The option on screen waits for its own page: no other option's price is shown meanwhile.
  const browsedPending = priceLoadable(variants.find(v=>v.label===variant)) || Boolean(selectedColor) && !displayPrices.length && variants.some(v=>v.color===selectedColor&&priceLoadable(v));
  const headAmount = browsedPending ? 0 : displayPrices.length === 1 ? displayPrices[0] : displayPrices.length ? NaN : Number(amount);
  const storePriceText = browsedPending ? (optionPricing.length ? tx("уточняем…","aniqlanmoqda…","checking…") : "—") : displayPrices.length > 1 ? tx(`от ${sourceFormat(displayPrices[0])}`, `${sourceFormat(displayPrices[0])} dan`, `from ${sourceFormat(displayPrices[0])}`) : headAmount > 0 ? sourceFormat(headAmount) : optionPricing.length ? tx("уточняем…","aniqlanmoqda…","checking…") : "—";
  // The catalog's price before the store's discount (USD cards), crossed out here and kept with the cart item.
  // Then the chosen option's own "before" price, then the one the store gave for the whole product.
  const optionReference = variants.find(item => item.price !== undefined && item.price === Number(amount) && item.compareAtPrice)?.compareAtPrice;
  const catalogReference = currentCatalogSeed && !currentCatalogSeed.priceNeedsConfirmation && currency === "USD" ? currentCatalogSeed.referenceUsd : undefined;
  const referencePrice = catalogReference ?? optionReference ?? importReference;
  // Crossed out next to the price shown at the top (the same reference, matched to that price).
  const shownReference = catalogReference ?? variants.find(item => item.price !== undefined && item.price === headAmount && item.compareAtPrice)?.compareAtPrice ?? importReference;
  const discount = storeDiscount({ usd: headAmount, sourcePrice: headAmount, sourceReferencePrice: shownReference });
  const checkedTime = importedAt ? `${String(new Date(importedAt).getHours()).padStart(2, "0")}:${String(new Date(importedAt).getMinutes()).padStart(2, "0")}` : "";
  // Locked: what Atlas got from the store (all of it once the check succeeded) or what an Atlas catalog card fixes.
  // Verified with the store, or typed by the customer for a store Atlas does not read: the item can be ordered.
  const orderable = sourceCheckStatus === "verified" || sourceCheckStatus === "manual" || sourceCheckStatus === "catalog";
  // Nothing chosen yet among several options: an honest "from" total for the lowest-priced option that can be ordered
  // (in the colour being viewed, or in any colour while none is chosen). Priced like the real choice; the server prices that.
  const fromSums = (() => {
    if (picks.length || variants.length < 2 || !orderable || checking) return null;
    const pool = variantsForColor.length ? variantsForColor : variants;
    const cheapest = pool.filter(item => isOrderableVariant(item) && item.quantity !== 0 && priceOf(item.label) > 0)
      .sort((a, b) => priceOf(a.label) - priceOf(b.label))[0];
    const items = cheapest ? previewFor([[cheapest.label, 1]]) : [];
    return items.length ? sumQuotes(items.map(item => item.quote)) : null;
  })();
  // Options listed and none of them on sale: the add buttons say so and stay inactive, never lead to an empty step.
  const stock = optionStock(variants);
  const nothingToChoose = !checking && orderable && (stock === "sold-out" || stock === "unconfirmed");
  const soldOutText = tx("Нет в наличии в магазине", "Do‘konda mavjud emas", "Out of stock at the store");
  const noStockText = stock === "unconfirmed" ? tx("Наличие не подтверждено магазином", "Do‘kon mavjudligini tasdiqlamadi", "The store has not confirmed stock") : soldOutText;
  // A failed check whose answer was "every option sold out" (the store's own words, not a guess).
  const soldOutAtStore = !checking && sourceCheckStatus === "failed" && storeSoldOut;
  // Until an option is chosen the add buttons name the next step (colour, then size or option) and lead to it.
  const needsChoice = !checking && orderable && variants.length > 1 && !picks.length && !nothingToChoose;
  const sizeStepShown = (variantColors.length === 0 || Boolean(selectedColor)) && !complexVariants && variantSizes.length > 0;
  const nextChoiceText = variantColors.length > 1 && !selectedColor ? c.selectColor : sizeStep && sizeStepShown ? lc.chooseSize : c.selectVariant;
  /** Scrolls to the step still to choose in and focuses its first open button; nothing is marked as an error. */
  function focusChoice() {
    window.setTimeout(() => {
      const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find(element => element.getClientRects().length > 0 && !(element as HTMLButtonElement).disabled);
      const target = (variantColors.length > 1 && !selectedColor ? shown(".lo-colours-aside .variant-options button, .lo-colours-main .variant-options button") : undefined)
        ?? shown('[data-order-variant] .variant-options.sizes button[aria-pressed="false"], [data-order-variant] .lo-option-chips button[aria-pressed="false"], [data-order-variant] .vp-axis button[aria-pressed="false"]')
        ?? shown("[data-order-variant] button, [data-order-variant] input")
        ?? document.getElementById("variant") ?? undefined;
      target?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      target?.focus({ preventScroll: true });
    }, 0);
  }
  // The transit window uses the same speed as the quote. Unknown dispatch countries have no published window.
  const hasDeliveryWindow = deliveryRegions.some(region => region.countries.includes(country));
  const linkStoreRule = storeShippingRule(pricing, { sourceUrl: source || url, country });
  const speedRange = hasDeliveryWindow && orderable && !nothingToChoose && !soldOutAtStore ? daysRangeFor(pricing, [country], previewSpeed) : null;
  const speedFaster = previewSpeed === "standard" && hasDeliveryWindow ? fasterText(pricing, [country], lang) : "";
  const speedLine = <p className="lo-speed">
    <span className="lo-speed-label">{lc.speedLabel}</span>
    <span className="lo-speed-chip">{deliverySpeedCopy[lang].names[previewSpeed]}{previewSpeed === "express" && <Star size={14} className="speed-option-star" aria-hidden="true" />}</span>
    <small>{previewSpeed === "express" ? lc.standardInCart : speedFaster ? `${speedFaster} — ${lc.expressInCart}` : tx("Скорость доставки выберете в корзине.", "Yetkazish tezligini savatda tanlaysiz.", "Choose delivery speed in your cart.")}</small>
  </p>;
  // The field the shown message under the add button is about; a newer message (or none) unmarks it.
  const invalidField = issueField && formIssue === issueField.message ? issueField.id : "";
  const issueProps = (id: string) => invalidField === id ? { "aria-invalid": true, "aria-describedby": "link-form-issue" } : {};
  const atlasLoaded = sourceCheckStatus === "verified" && Boolean(atlasLocks);
  const locks: LockFields = {
    name: (catalogProductFlow || Boolean(atlasLoaded && atlasLocks?.name)) && !unlocked.name,
    price: (catalogPriceLocked || Boolean(atlasLoaded && atlasLocks?.price)) && !unlocked.price,
    shipping: (catalogProductFlow || Boolean(atlasLoaded && atlasLocks?.shipping)) && !unlocked.shipping,
    country: (catalogCountryLocked || Boolean(atlasLoaded && atlasLocks?.country)) && !unlocked.country,
    category: (catalogProductFlow || Boolean(atlasLoaded && atlasLocks?.category)) && !unlocked.weight,
    weight: (catalogProductFlow || Boolean(atlasLoaded && atlasLocks?.weight)) && !unlocked.weight,
  };
  const anyLocked = Object.values(locks).some(Boolean), allLocked = Object.values(locks).every(Boolean);
  // A confirmed and fully locked import keeps the details folded; anything to fill in or review stays open.
  const dataExpanded = dataOpen || (sourceCheckStatus !== "verified" && sourceCheckStatus !== "catalog") || !allLocked;
  const dataMode: "atlas" | "catalog" | "manual" = atlasLoaded ? "atlas" : anyLocked ? "catalog" : "manual";
  const ownerKnows = tx("Мы уже знаем о проблеме и можем связаться с вами.", "Muammo haqida bilamiz va siz bilan bog‘lanishimiz mumkin.", "We already know about the problem and may contact you.");
  const dataNote = dataMode === "manual" ? lc.locked.manualNote + (importProblem?.known && !importProblem.retry && sourceCheckStatus === "manual" ? " " + ownerKnows : "") : (dataMode === "atlas" ? lc.locked.note(checkedTime) : lc.locked.catalogNote) + (allLocked ? "" : " " + lc.locked.partNote);
  // The locked price is the chosen option's; with several options at different prices, each is shown in the list above.
  const lockedPriceText = displayPrices.length ? storePriceText : pickPrices.length > 1 ? lc.locked.byOption : pickPrices.length === 1 ? sourceFormat(pickPrices[0]) : Number(amount) > 0 ? storePriceText : storeBasePrice ? sourceFormat(storeBasePrice) : variants.some(item => item.price !== undefined) ? lc.locked.byOption : "—";
  const weightText = String(weight).replace(".", lang === "en" ? "." : ",");
  const dataSummary = [countryText, amount ? typedMoney(amount, currency) : "", validBoxedWeight(weight) !== undefined ? `${formatKg(validBoxedWeight(weight)!, lang)} ${lc.kg}` : ""].filter(Boolean).join(" · ");
  // The colour buttons: in the option card, and on wide screens also beside the photo, where the card hides its own.
  const colourPhoto = (color: string) => colorwayImages.find(g => g.color === color)?.images[0] ?? variants.find(v => v.color === color && v.image)?.image;
  // One picture for every colour tells nothing: the buttons then show names only.
  const colourPhotosDiffer = new Set(variantColors.map(colourPhoto).filter(Boolean)).size > 1;
  // A tile names the colour by its first part ("University Red" of "University Red/University Red/White") when that is
  // enough to tell the colours apart; otherwise the full name breaks at its slashes, never inside a word. The full name
  // stays in the step heading, the tooltip and the accessible name.
  const colourPrimaries = variantColors.map(color => describeSingleColorway(color).primary);
  // The chosen options named by their axes in the list under the picker ("Black / White · Big & Tall · 3XLT").
  const listAxes = variantAxes(variants);
  /** An option named by its axes ("Black / White · Big & Tall · 3XLT"), as in the list of picks and the cart card. */
  const pickText = (option: ProductVariant | undefined, label: string) => {
    const axesText = option ? listAxes.map(axis => { const value = axisValue(option, axis.name); return !value ? "" : axis.kind === "color" ? colourName(value) : axis.kind === "size" && value === option.size ? sizeDisplay(value) : value; }).filter(Boolean).join(" · ") : "";
    return axesText || (option?.size ? [option.color ? colourName(option.color) : "", sizeDisplay(option.size)].filter(Boolean).join(" · ") : option ? optionDisplay(variants).text(option) : label);
  };
  // Recased for display ("COLLEGIATE NAVY" → "Collegiate Navy"); the pick keeps the store's value.
  const colourName = (color: string) => { const primary = describeSingleColorway(color).primary; return displayOptionValue(colourPrimaries.filter(value => value === primary).length === 1 ? primary : color, "color").replace(/\//g, "/\u200b"); };
  // One price on every tile says nothing: when all colours cost the same, the tiles show only the name (the price
  // stays in the button label and the total below; 27 October 2026).
  const colourPricesSame = variantDisplayPrices(variants).length <= 1;
  // Three shapes for the colours (29 October 2026, owner: no empty space around small photos, and no colour hidden).
  // Up to six colours with their own photos: tiles whose photo fills the tile, the name under it, filling the width.
  // More: the same tiles in one row that scrolls sideways, the chosen one kept in view. No photos: name chips.
  const colourMode = !colourPhotosDiffer ? "names" : variantColors.length > 6 ? "rail" : "tiles";
  const colourHeading = ((colourMode === "rail" && colourPeek) || selectedColor) ? displayOptionValue(((colourMode === "rail" && colourPeek) || selectedColor) as string, "color") : graphicsGroups ? tx("Выберите видеокарту","Videokartani tanlang","Choose a graphics card") : c.selectColor;
  // Sizes with a fit word ("M Tall", "XL Short") fall into labelled rows — Regular, Short, Tall — whose tiles carry
  // the size only, so "3XL Short" no longer has to fit a phone tile (29 October 2026). One fit: a single grid.
  const sizeGroups = (() => {
    const groups: { fit: string; sizes: { size: string; base?: string }[] }[] = [];
    for (const size of variantSizes) {
      const match = /^(.+?)\s+(Short|Tall|Long|Petite|Big|Slim|Wide|Regular)$/i.exec(size);
      const fit = match ? match[2][0].toUpperCase() + match[2].slice(1).toLowerCase() : "";
      let group = groups.find(item => item.fit === fit);
      if (!group) { group = { fit, sizes: [] }; groups.push(group); }
      group.sizes.push({ size, base: match ? match[1] : undefined });
    }
    return groups.sort((a, b) => (a.fit ? 1 : 0) - (b.fit ? 1 : 0));
  })();
  const sizeTile = (size:string,shown?:string)=>{const choices=variantsForColor.filter(item=>item.size===size),choice=choices.find(isOrderableVariant),price=choice?.price;return <button type="button" key={size} aria-pressed={Boolean(choice&&picked[choice.label])} disabled={!choice} aria-label={!choice?`${sizeDisplay(size)} — ${k.outOfStock}`:[sizeDisplay(size),price!==undefined&&sizePricesDiffer?sourceFormat(price):"",stockText(choice,k)].filter(Boolean).join(", ")} onClick={()=>choice&&togglePick(choice)}><span>{shown??sizeTileText(sizeDisplay(size))}</span></button>};
  const colourOptions = <div className={`variant-options lo-colour-${colourMode}`} style={{ "--cols": Math.min(variantColors.length, variantColors.length > 4 ? 3 : 4) } as CSSProperties} onMouseLeave={() => setColourPeek("")} onScroll={colourMode === "rail" ? event => { const row = event.currentTarget; row.toggleAttribute("data-end", row.scrollLeft + row.clientWidth >= row.scrollWidth - 4); } : undefined}>{variantColors.map(color=>{const options=variants.filter(v=>v.color===color),photo=colourPhotosDiffer?colourPhoto(color):undefined,stock=options.some(v=>v.available&&v.quantity!==0),colorPrices=variantDisplayPrices(options),priceText=colorPrices.length>0?sourceFormat(colorPrices[0])+(colorPrices.length>1?` – ${sourceFormat(colorPrices[colorPrices.length-1])}`:""):"";return <button type="button" key={color} title={color} className={stock?undefined:"is-out"} aria-label={[color,priceText,stock?"":k.outOfStock].filter(Boolean).join(", ")} aria-pressed={selectedColor===color} onClick={()=>selectColorway(color)} onMouseEnter={()=>setColourPeek(color)} onFocus={()=>setColourPeek(color)} onBlur={()=>setColourPeek("")}>
    {/* eslint-disable-next-line @next/next/no-img-element -- a small store photo through sizedImage, as elsewhere on this page */}
    {photo&&<img src={sizedImage(photo,240)} alt="" width={112} height={112} decoding="async" data-loading="" onLoad={event=>{event.currentTarget.removeAttribute("data-loading")}} ref={el=>{if(el?.complete&&el.naturalWidth)el.removeAttribute("data-loading")}} onError={event=>{event.currentTarget.removeAttribute("data-loading");retryOriginal(event.currentTarget,photo)}}/>}<span>{colourName(color)}</span>{priceText&&!colourPricesSame&&<small className="lo-colour-price">{priceText}</small>}{!stock&&<small>{k.outOfStock}</small>}</button>})}</div>;
  // The item data card: in the right column under the total, or, for a store Atlas does not read (the customer types
  // every field), under the item card across the wide left column. Rendered in one place only.
  const manualLayout = sourceCheckStatus === "manual";
  // The product page's own values (app/product-detail.tsx): the heading level, the hero sum and what the trust row says.
  const TitleTag = catalogMode && !inSheet ? "h1" : "h2";
  // A dated card before its check: the recorded price, priced like one option, as an estimate ("≈").
  const awaitingCheck = datedCatalog && sourceCheckStatus === "idle" && !checking;
  const datedSums = (() => {
    if (!awaitingCheck || !(Number(amount) > 0)) return null;
    const items = previewFor([[tx("Вариант уточним", "Variant aniqlanadi", "Option to confirm"), 1]]);
    return items.length ? sumQuotes(items.map(item => item.quote)) : null;
  })();
  const heroAmounts = previewSums ?? fromSums ?? datedSums;
  const heroTotal = nothingToChoose || !heroAmounts ? null : orderBill(heroAmounts.total - heroAmounts.customsDuty, heroAmounts.customsDuty).total;
  const heroFrom = !nothingToChoose && !previewSums && Boolean(fromSums);
  const checkDated = () => { setFormIssue(""); void load(requestedUrl); };
  const catalogCheckedAt = seed?.sourceCheckedAt ?? (seed?.observedOn ? Date.parse(seed.observedOn) || undefined : undefined);
  const trustChecked = sourceCheckStatus === "verified" ? { at: importedAt } : sourceCheckStatus === "catalog" ? { at: catalogCheckedAt } : null;
  // The store's own description (a catalog card keeps it), else the declaration text Atlas drafted from the page.
  const aboutText = (seed?.description ?? "").trim() || declaration.trim();
  const finishSheet = () => <div className="lo-sheet lo-sheet-finish">
    <section className={"lo-card lo-data" + (dataExpanded ? " open" : "")}>
      <button type="button" className="lo-data-toggle" aria-expanded={dataExpanded} aria-controls="lo-data-fields" onClick={() => setDataOpen(!dataExpanded)}>
        <span>
          <span className="lo-data-title"><b>{lc.data}</b>{dataMode !== "manual" && <span className="lo-data-badge"><Lock size={12} aria-hidden="true" />{dataMode === "atlas" ? lc.locked.badge : lc.locked.catalogBadge}</span>}</span>
          <small>{!dataExpanded ? dataSummary : !allLocked ? lc.fillFromStore : dataMode === "atlas" ? lc.locked.hint : lc.locked.catalogHint}</small>
        </span>
        <span aria-hidden="true" className="lo-data-sign">{dataExpanded ? "−" : "+"}</span>
      </button>
      <div id="lo-data-fields" className="lo-data-fields" hidden={!dataExpanded}>
        <p className="lo-note lo-data-note">{dataMode === "manual" ? <Info size={16} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}<span>{dataNote}</span></p>
        {locks.name ? <LockedFacts stack hint={lc.locked.value} rows={[{ id: "name", label: c.name, value: name }]} /> : <div className="field lo-name-field">
          <label htmlFor="name">{c.name}</label>
          <input id="name" {...issueProps('name')} required maxLength={140} value={name} onChange={(e) => {
            setName(e.target.value);
            // An Atlas estimate follows the name ("boots", "t-shirt"); a weight the customer or the store gave stays.
            if(weightBasis==="estimate"||weightBasis==="title"){const estimate=estimateBoxedWeight(category,e.target.value);setWeight(String(estimate.kg));setWeightBasis(estimate.basis==="title"?"title":"estimate")}
          }} placeholder={c.namePlaceholder} />
        </div>}
        <div className="lo-blocks">
          <fieldset className="lo-block">
            <legend>{k.blocks.price}</legend>
            {locks.price ? <LockedFacts hint={lc.locked.value} rows={[{ id: "amount", label: k.price, value: lockedPriceText }, { id: "currency", label: k.currency, value: currency }]} /> : <div className="lo-block-row">
              <div className="field">
                <label htmlFor="amount">{k.price}</label>
                <span className="lo-unit-input"><input id="amount" {...issueProps('amount')} type="number" inputMode="decimal" required min=".01" step=".01" value={amount} onChange={(e) => {setAmount(e.target.value); }} /><span aria-hidden="true">{currency}</span></span>
              </div>
            </div>}
            {variants.some(item => item.price !== undefined) && picks.length > 1 && <small className="micro">{tx("У каждого выбранного варианта своя цена магазина.","Har bir tanlangan variantning o‘z do‘kon narxi bor.","Each chosen option keeps its own store price.")}</small>}
          </fieldset>
          <fieldset className="lo-block">
            <legend>{k.blocks.storeShipping}</legend>
            {/* This store's own threshold (lib/market/store-shipping.ts), else the operator's rule. */}
            <p className="micro">{linkStoreRule.freeFromUsd === null ? k.storeShippingAlways(formatPriceUsd(linkStoreRule.chargeUsd, lang)) : linkStoreRule.freeFromUsd > 0 ? k.storeShippingRule(formatPriceUsd(linkStoreRule.freeFromUsd, lang), formatPriceUsd(linkStoreRule.chargeUsd, lang)) : k.storeShippingFree}</p>
          </fieldset>
          <fieldset className="lo-block">
            <legend>{k.blocks.country}</legend>
            {locks.country ? <LockedFacts hint={lc.locked.value} rows={[{ id: "ship-country", label: tx("Страна", "Mamlakat", "Country"), value: countryText }]} /> : <>
              <div className="field">
                <label htmlFor="ship-country" className="sr-only">{c.shipCountry}</label>
                {/* Only the countries /delivery has a tariff for, then «Другая страна» (owner, 2 November 2026). A country an import
                    named without a tariff stays in the state with its name and shows as «Другая страна» here. */}
                <select id="ship-country" className="select-control" aria-describedby={!hasCountryTariff(canonicalCountry(country)) ? "ship-country-note" : undefined} value={formCountryOption(canonicalCountry(country))} onChange={(e) => { setCountry(canonicalCountry(e.target.value));  }}>
                  {formCountries().map((value) => <option key={value} value={value}>{countryLabel(value,lang)}</option>)}
                </select>
              </div>
              {formCountryOption(canonicalCountry(country)) === "Другая страна" && <div className="field">
                <label htmlFor="other-country">{c.otherCountry}</label>
                <input id="other-country" {...issueProps('other-country')} required maxLength={60} value={country === "Другая страна" ? otherCountry : countryLabel(canonicalCountry(country), lang)} onChange={(e) => { setCountry("Другая страна"); setOtherCountry(e.target.value); }} />
              </div>}
              {!hasCountryTariff(canonicalCountry(country)) && <p id="ship-country-note" className="micro lo-country-note" role="note">{tx("Для этой страны у Atlas пока нет своего тарифа: доставка в сумме — оценка по базовому тарифу. Точную стоимость Atlas подтвердит перед выкупом, доплата — только с вашего согласия.","Bu mamlakat uchun Atlasda hozircha alohida tarif yo‘q: summadagi yetkazish — asosiy tarif bo‘yicha taxmin. Aniq narxni Atlas xariddan oldin tasdiqlaydi, qo‘shimcha to‘lov — faqat roziligingiz bilan.","Atlas has no tariff of its own for this country yet: the delivery in the total is an estimate at the base rate. Atlas confirms the exact cost before buying; any extra payment needs your consent.")}</p>}
            </>}
          </fieldset>
          <fieldset className="lo-block">
            <legend>{k.blocks.weight}</legend>
            {locks.category && locks.weight ? <LockedFacts hint={lc.locked.value} rows={[{ id: "category", label: k.category, value: displayCategoryName(category, lang) }, { id: "weight", label: k.boxedWeight, value: weightText }]} /> : <div className="lo-block-stack">
              {/* Categories as one tap each instead of a drop-down (29 October 2026): the choice sets the Atlas weight
                  estimate at once, and the chosen one is visible without opening anything. */}
              <div className="field lo-cat-field">
                <span className="lo-field-label" id="category-label">{k.category}</span>
                <div className="lo-cat-chips" role="radiogroup" aria-labelledby="category-label">
                  {weightCategories.map((value) => <button type="button" role="radio" key={value} aria-checked={canonicalCategory(category) === value} onClick={() => {
                    const estimate = estimateBoxedWeight(value, name);
                    setCategory(value);
                    setWeight(String(estimate.kg));
                    setWeightBasis(estimate.basis === "title" ? "title" : "estimate");
                    setWeightOrigin(tx("Оценка Atlas","Atlas bahosi","Atlas estimate"));
                  }}>{displayCategoryName(value,lang)}</button>)}
                </div>
              </div>
              <div className="field">
                <label htmlFor="weight">{k.boxedWeight}</label>
                <span className="lo-unit-input lo-unit-short"><input id="weight" {...issueProps('weight')} type="number" inputMode="decimal" required min=".01" max="49.5" step=".01" value={weight}
                  onChange={(e) => { setWeight(e.target.value); setWeightBasis("customer"); setWeightOrigin(tx("Указан покупателем","Xaridor kiritdi","Entered by customer"));  }}
                  onBlur={() => {
                    const valid=validBoxedWeight(weight);
                    if(valid!==undefined){setWeight(String(valid));return}
                    const estimate=estimateBoxedWeight(category,name);
                    setWeight(String(estimate.kg));
                    setWeightBasis(estimate.basis==="title"?"title":"estimate");
                    setWeightOrigin(tx("Оценка Atlas","Atlas bahosi","Atlas estimate"));
                    toast.error(tx("Вес должен быть от 0,01 до 49,5 кг. Вернули оценку Atlas.","Og‘irlik 0,01–49,5 kg bo‘lishi kerak. Atlas bahosi qaytarildi.","Weight must be between 0.01 and 49.5 kg. The Atlas estimate was restored."));
                  }} /><span aria-hidden="true">{lc.kg}</span></span>
              </div>
            </div>}
            {/* A locked estimate is not the customer's to correct: the warehouse weighs the parcel. */}
            <small className={"micro lo-weight-basis" + ((weightBasis === "estimate" || weightBasis === "title") && !locks.weight ? " estimate" : "")}>{locks.weight && (weightBasis === "estimate" || weightBasis === "title") ? lc.locked.weight : weightNote}</small>
            <small className="micro">{k.weightRule(formatKg(packagingKg, lang))}{previewWeight ? ` ${k.parcelWeight(formatKg(previewWeight, lang))}.` : ""}</small>
          </fieldset>
        </div>
      </div>
    </section>
    </div>;
  return (
    <div className={"lo-page" + ((source || isSourcedFlow) && !showSourceForm ? " lo-page-loaded" : "") + (catalogMode ? " pd-page" : "") + (inSheet ? " pd-in-sheet" : "")}>
      {!catalogMode && <header className="orders-head"><div><h1>{lc.title}</h1><p>{(source || isSourcedFlow) && !showSourceForm ? lc.leadLoaded : lc.lead}</p></div></header>}

      {(showSourceForm || (!requestedUrl && resumeChecked)) && <form className="lo-link" action="/order-by-link" method="get" onSubmit={(e) => {
        e.preventDefault();
        if (!busy) openLink(String(new FormData(e.currentTarget).get("url") ?? ""));
      }} aria-busy={busy} noValidate>
        <input type="hidden" name="lang" value={lang} />
        <label className="sr-only" htmlFor="source-url">{lc.label}</label>
        <span className="lo-link-field"><Link2 size={20} aria-hidden="true" /><input
          id="source-url"
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          required
          value={url}
          disabled={busy}
          aria-invalid={!!linkError}
          aria-describedby={linkError ? "source-url-error" : undefined}
          onInput={(e) => changeLinkInput(e.currentTarget.value)}
          // Back to the loaded product when "Изменить ссылку" was opened by mistake and nothing was typed yet.
          onKeyDown={(e) => {
            if (e.key !== "Escape" || url || (!source && !resumeEditedLink.current)) return;
            e.preventDefault();
            const interrupted = resumeEditedLink.current;
            resumeEditedLink.current = "";
            setUrl(requestedUrl || source);
            setShowSourceForm(false);
            if (interrupted) void load(interrupted);
          }}
          // A pasted store link starts the calculation at once: no second tap on "Рассчитать", and the store is asked
          // while the customer would still be reaching for the button. Anything else pastes as usual.
          onPaste={(e) => {
            const link = orderLinkIn(e.clipboardData.getData('text'));
            if (!link) return;
            e.preventDefault();
            clip.used();
            openLink(link);
          }}
          placeholder={lc.placeholder}
        /><PasteButton targetId="source-url" locale={lang} disabled={busy} ready={clip.ready && !source} onPaste={text => {
          clip.used();
          const link = orderLinkIn(text);
          if (link) openLink(link);
          else changeLinkInput(text);
        }}/></span>
        <button className="btn primary lo-link-submit" disabled={busy}>{busy ? <Loader2 className="spin" size={18} aria-hidden="true" /> : null}{busy ? c.get : lc.calculate}</button>
      </form>}
      {(showSourceForm || (!requestedUrl && resumeChecked)) && linkError && <p id="source-url-error" className="basket-consent-error" role="alert">{linkError}</p>}
      {(showSourceForm || (!requestedUrl && resumeChecked)) && linkError === wordsNotLink(lang) && <WordsHelp text={url.trim()} locale={lang} />}
      {!catalogMode && !inSheet && <div hidden={busy || !!source || !(showSourceForm || (!requestedUrl && resumeChecked))}>
        <ScanAssistant key={viewer} openOrder={line=>void load(line.url,false,line)}/>
      </div>}
      {(showSourceForm || (!requestedUrl && resumeChecked)) && !source && !busy && <><div className="lo-hints"><p>{lc.hint}</p><div className="home-hero-links"><Link href="/batch-import">{lc.batch}</Link></div></div>
        {/* Unfinished items from this device: back to the choice in one tap; the total is worked out again there. */}
        {recentDrafts.length > 0 && <section className="lo-recent" aria-labelledby="lo-recent-title">
          <h2 id="lo-recent-title">{lc.recent.title}</h2>
          <ul>{recentDrafts.map(draft => {
            const host = (() => { try { return new URL(draft.source).hostname.replace(/^www[.]/, ""); } catch { return ""; } })();
            return <li key={draftKeyFor(draft)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a 48 px store photo through sizedImage, as elsewhere on this page */}
              {draft.image ? <img src={sizedImage(draft.image, 96)} alt="" width={48} height={48} loading="lazy" decoding="async" onError={event => { retryOriginal(event.currentTarget, draft.image); }} /> : <span className="lo-recent-photo" aria-hidden="true"><Link2 size={18} /></span>}
              <span className="lo-recent-copy"><b>{draft.name}</b><small>{host}</small></span>
              <Link className="btn secondary lo-recent-go" href={draftAddress(draft)} aria-label={`${lc.recent.continue}: ${draft.name}`}><span className="lo-recent-go-text">{lc.recent.continue}</span><ArrowRight size={16} aria-hidden="true" /></Link>
            </li>;
          })}</ul>
        </section>}
        {/* Before a link: where to take one (stores that work, the way in three steps) beside the blank bill. */}
        <div className="lo-empty">
          <section className="lo-where" aria-labelledby="lo-where-title">
            <h2 id="lo-where-title">{lc.where.title}</h2>
            <ul className="lo-where-stores">{heroStores.map(store => <li key={store.key}><a href={storefrontUrl(store)} target="_blank" rel="noopener noreferrer"><StoreLogo brand={store} size={20} />{store.name}<span className="sr-only"> ({lc.openStore})</span></a></li>)}<li><Link className="lo-where-all" href="/stores">{lc.where.all(storeBrands.length)}</Link></li></ul>
            <ol className="lo-where-steps">{lc.where.steps.map(step => <li key={step}>{step}</li>)}</ol>
          </section>
          <BlankBill pricing={pricing} locale={lang}/>
        </div></>}

      {!catalogMode && (isSourcedFlow || source) && !showSourceForm && <div className="lo-source" aria-live="polite">
        {source && !checking
          ? <a className="lo-source-host" href={source} target="_blank" rel="noopener noreferrer" title={source}><Link2 size={16} aria-hidden="true" /><span>{sourceShort}</span><ExternalLink size={14} aria-hidden="true" /><span className="sr-only"> ({lc.openStore})</span></a>
          : <span className="lo-source-host"><Link2 size={16} aria-hidden="true" /><span>{sourceShort}</span></span>}
        {/* The check itself is told in the card below; here only the way back to another link, once it is done. */}
        {/* One line on every screen (29 October 2026, owner: the link card was tall and loud): on phones the two actions
            are round icon buttons beside the link, with their words for screen readers; they stay usable during the check. */}
        <span className="lo-source-actions">
          <button type="button" className="lo-source-link" aria-label={lc.change} title={lc.change} onClick={editLink}><PencilLine size={16} aria-hidden="true" /><span className="lo-source-word">{lc.change}</span></button>
          <button type="button" className="lo-source-link" aria-label={lc.replace} title={lc.replaceHint} onClick={() => void replaceLink()}><ClipboardPaste size={16} aria-hidden="true" /><span className="lo-source-word">{lc.replace}</span></button>
        </span>
      </div>}

      {resumedFrom && resumedFrom === requestedUrl && !added && <div className="lo-resumed" role="status">
        <Info size={16} aria-hidden="true" />
        <span>{lc.resumed((() => { try { return new URL(resumedFrom).hostname.replace(/^www\./, ""); } catch { return resumedFrom; } })())}</span>
        <button type="button" className="lo-source-link" onClick={startNewLink}>{lc.startNew}</button>
      </div>}
      {pendingAdd.sending && !added && <p className="lo-pending" role="status"><Loader2 className="spin" size={16} aria-hidden="true" />{lc.pending.sending}</p>}
      {!catalogMode && added && <div className="lo-added" role="status">
        <Check size={20} aria-hidden="true" />
        <div><b>{tx(`В корзине: +${added.units} шт.`, `Savatda: +${added.units} dona`, `Added to cart: ${added.units} pcs`)}</b><small>{tx("Можно выбрать другой вариант или вставить ссылку на следующий товар — корзина сохранится.", "Boshqa variantni tanlash yoki keyingi tovar havolasini qo‘yish mumkin — savat saqlanadi.", "Choose another option or paste the next product link — your cart is kept.")}</small></div>
        <span className="lo-added-actions">
          <button type="button" className="btn secondary" onClick={startNewLink}><Link2 size={16} aria-hidden="true" />{tx("Следующий товар", "Keyingi tovar", "Next item")}</button>
          <Link className="btn primary" href="/cart"><ShoppingBag size={16} aria-hidden="true" />{tx("В корзину", "Savatga", "Go to cart")}</Link>
        </span>
      </div>}
      {note && !source && <div className="notice" role="status"><p>{note}</p></div>}
      {source && !checking && sourceCheckStatus==='failed' && <div className={"notice" + (soldOutAtStore ? " lo-sold-out" : "")} role="status">
        <p>{soldOutAtStore
          ? tx('Нет в наличии в магазине: сейчас магазин не продаёт ни один вариант по этой ссылке. Проверьте позже или выберите другой товар.','Do‘konda mavjud emas: hozir bu havoladagi birorta variant ham sotuvda yo‘q. Keyinroq tekshiring yoki boshqa tovar tanlang.','Out of stock at the store: none of the options at this link is on sale right now. Check again later or choose another item.')
          : tx('Магазин пока не предоставил проверяемую цену или варианты. Повторите автоматическую загрузку позже.','Do‘kon hozircha tekshiriladigan narx yoki variantlarni bermadi. Avtomatik yuklashni keyinroq takrorlang.','The store has not supplied a verifiable price or options yet. Retry automatic import later.')}</p>
        <button type="button" className="btn secondary" onClick={()=>void load(source)}>{soldOutAtStore ? tx('Проверить снова','Qayta tekshirish','Check again') : tx('Повторить автозагрузку','Avtomatik yuklashni takrorlash','Retry automatic import')}</button>
      </div>}

      {source && !checking && sourceCheckStatus==='manual' && importProblem?.retry && <div className={"notice lo-manual-store"+(quoteHref?" with-quote":"")} role="status">
        <p>{tx('Не получилось загрузить товар автоматически.','Tovarni avtomatik yuklab bo‘lmadi.','We couldn’t load the item automatically.')}{importProblem?.known ? ' ' + ownerKnows : ''}</p>
        {quoteHref && <QuoteViaTelegram href={quoteHref} tx={tx}/>}
        <p>{quoteHref ? tx('Или сами: откройте товар на сайте магазина и впишите название, цену, вариант и доставку — оператор Atlas сверит их перед выкупом.','Yoki o‘zingiz: tovarni do‘kon saytida oching va nomi, narxi, varianti va yetkazishni kiriting — Atlas operatori xariddan oldin ularni solishtiradi.','Or do it yourself: open the item on the store’s site and enter the name, price, option and shipping — an Atlas operator checks them before buying.')
          : tx('Откройте его на сайте магазина и впишите название, цену, вариант и доставку сами — оператор Atlas сверит их перед выкупом.','Uni do‘kon saytida oching va nomi, narxi, varianti va yetkazishni o‘zingiz kiriting — Atlas operatori xariddan oldin ularni solishtiradi.','Open it on the store’s site and enter the name, price, option and shipping yourself — an Atlas operator checks them before buying.')}</p>
        <span className="lo-added-actions">
          <a className="btn secondary" href={source} target="_blank" rel="noopener noreferrer">{tx('Открыть товар в магазине','Tovarni do‘konda ochish','Open the item in the store')}<ExternalLink size={14} aria-hidden="true" /></a>
          <button type="button" className="btn secondary" onClick={()=>void load(source)}>{tx('Повторить автозагрузку','Avtomatik yuklashni takrorlash','Retry automatic import')}</button>
        </span>
        <DeviceBookmarklet tx={tx}/>
      </div>}
      {source && !checking && sourceCheckStatus==='manual' && !importProblem?.retry && <div className={"notice lo-manual-store"+(quoteHref?" with-quote":"")} role="status">
        <p>{tx('Atlas не получает данные этого товара автоматически.','Atlas bu tovar ma’lumotlarini avtomatik olmaydi.','Atlas does not get this item\'s details automatically.')}</p>
        {quoteHref && <QuoteViaTelegram href={quoteHref} tx={tx}/>}
        <p>{quoteHref ? tx('Или сами: откройте товар на сайте магазина и впишите название, цену, вариант и доставку — оператор Atlas сверит их перед выкупом.','Yoki o‘zingiz: tovarni do‘kon saytida oching va nomi, narxi, varianti va yetkazishni kiriting — Atlas operatori xariddan oldin ularni solishtiradi.','Or do it yourself: open the item on the store’s site and enter the name, price, option and shipping — an Atlas operator checks them before buying.')
          : tx('Откройте товар на сайте магазина и впишите название, цену, вариант и доставку сами — оператор Atlas сверит их перед выкупом.','Tovarni do‘kon saytida oching va nomi, narxi, varianti va yetkazishni o‘zingiz kiriting — Atlas operatori xariddan oldin ularni solishtiradi.','Open the item on the store\'s site and enter the name, price, option and shipping yourself — an Atlas operator checks them before buying.')}</p>
        <a className="btn secondary" href={source} target="_blank" rel="noopener noreferrer">{tx('Открыть товар в магазине','Tovarni do‘konda ochish','Open the item in the store')}<ExternalLink size={14} aria-hidden="true" /></a>
      </div>}

      {(source || checking) && (
        <form
          id="link-order-form"
          className={"pd link-order-data-form" + (checking ? " is-checking" : " is-ready") + (manualLayout && !checking ? " manual" : "")}
          noValidate
          aria-busy={checking}
          onChangeCapture={() => setFormIssue("")}
          onSubmit={async (e) => {
            e.preventDefault();
            if (checking) return;
            if (catalogMode) setAddTriedFor(draftKey);
            try {
              if(!orderable){
                const message=tx('Загрузка ещё не завершилась. Дождитесь результата или вставьте ссылку повторно.','Yuklash hali tugamadi. Natijani kuting yoki havolani qayta kiriting.','Import has not finished. Wait for the result or enter the link again.');
                setFormIssue(message);toast.error(message);return;
              }
              // Enter in a field while nothing is on sale: the same honest words as the inactive button.
              if(nothingToChoose){setFormIssue(noStockText);return;}
              const missing=[
                {id:'name',invalid:!name.trim(),message:tx('Введите название товара.','Tovar nomini kiriting.','Enter the item name.')},
                {id:'variant',invalid:!picks.length,message:tx('Выберите или укажите цвет, размер либо модель.','Rang, o‘lcham yoki modelni tanlang yoki kiriting.','Choose or enter a color, size, or model.')},
                {id:'variant',invalid:picks.some(([label,quantity])=>{const left=pickedVariant(label)?.quantity;return left!==undefined&&quantity>left}),message:tx('Для одного из вариантов выбрано больше, чем осталось у магазина.','Variantlardan biri uchun do‘konda qolganidan ko‘p tanlangan.','One option is chosen in a larger quantity than the store has left.')},
                {id:'variant',invalid:picks.some(([label])=>priceLoadable(pickedVariant(label))),message:optionPricing.length?tx('Уточняем у магазина цену выбранного варианта — пара секунд.','Do‘kondan tanlangan variant narxini aniqlayapmiz — bir necha soniya.','Checking the chosen option’s price with the store, a few seconds.'):tx('Магазин не назвал цену этого варианта. Выберите другой или вставьте ссылку на него со страницы магазина.','Do‘kon bu variant narxini aytmadi. Boshqasini tanlang yoki do‘kon sahifasidagi havolasini qo‘ying.','The store gave no price for this option. Choose another or paste its link from the store page.')},
                {id:'other-country',invalid:country==='Другая страна'&&!otherCountry.trim(),message:tx('Укажите страну фактической отправки.','Haqiqiy jo‘natish mamlakatini kiriting.','Enter the actual dispatch country.')},
                {id:'amount',invalid:picks.length?picks.some(([label])=>!(priceOf(label)>0)):!(Number(amount)>0),message:tx('Укажите цену товара больше нуля.','Tovar narxini noldan katta kiriting.','Enter an item price greater than zero.')},
                {id:'weight',invalid:validBoxedWeight(weight)===undefined,message:tx('Укажите вес товара с коробкой от 0,01 до 49,5 кг.','Qadoq bilan vaznni 0,01–49,5 kg oralig‘ida kiriting.','Enter boxed weight from 0.01 to 49.5 kg.')},
                {id:'manual-confirm',invalid:sourceCheckStatus==='manual'&&!manualConfirmed,message:tx('Подтвердите, что сверили название, цену, вариант и доставку со страницей магазина.','Nomi, narxi, varianti va yetkazishni do‘kon sahifasi bilan solishtirganingizni tasdiqlang.','Confirm that you checked the name, price, option and shipping against the store page.')},
              ].find(field=>field.invalid);
              if(missing){
                setFormIssue(missing.message);setIssueField({id:missing.id,message:missing.message});
                const lockOf:Record<string,keyof LockFields>={name:'name',amount:'price',shipping:'shipping','other-country':'country',weight:'weight'};
                const lockedField=lockOf[missing.id];
                if(lockedField&&locks[lockedField])setUnlocked(current=>({...current,[lockedField]:true}));
                // Fields folded under "Calculation details" must be visible before they can take focus.
                if(['name','other-country','amount','shipping','weight'].includes(missing.id))setDataOpen(true);
                // An option still to choose: its step, whichever copy of it is on screen (colours sit beside the photo on wide screens).
                if(missing.id==='variant'){focusChoice();return;}
                window.setTimeout(()=>{
                  const target=window.document.getElementById(missing.id);
                  target?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});
                  target?.focus({preventScroll:true});
                },0);
                return;
              }
              setFormIssue("");
              // The account is still loading (the button waits), or could not be loaded: say so and try again, never
              // send a signed-in customer to the sign-in page.
              if (!ready && !isGuest) {
                if (status === "error") { setFormIssue(accountError ?? lc.pending.failed); void refresh(); }
                return;
              }
              const img = image ? safeImage(image, source) : "";
              if (image && !img)
                 throw Error(tx("Изображение должно иметь публичный HTTPS-адрес.","Rasm ommaviy HTTPS manziliga ega bo‘lishi kerak.","The image must have a public HTTPS URL."));
              // One cart line per chosen option, each with its own store price, option ID and photo.
              const productFor = (label: string): Product => {
                const option = pickedVariant(label);
                const optionImage = option?.image ? safeImage(option.image, source) : undefined;
                const photo = optionImage || img || "";
                return {
                ...baseProduct,
                id: variantSourceUrl(source,option) + "#" + label,
                sourceUrl: variantSourceUrl(source,option),
                usd: toUsd(priceOf(label), currency, pricing.rates),
                image: photo,
                sourceImages: variantGallery(option,colorwayImages,source).length?variantGallery(option,colorwayImages,source):dedupeSafeImages([photo,...(!option?.color?images:[])],source,12),
                sourceVariantId: option?.id,
                sourceProductId:option?.productId,sourceSellerId:option?.sellerId,sourceOfferId:option?.offerId,sourceColorId:option?.colorId,sourceOptions:option?.options,
                variants: [label],
                sourcePrice: priceOf(label),
                };
              };
              const baseProduct: Product = {
                id: source,
                name: name.trim(),
                brand: brand || new URL(source).hostname,
                category,
                usd: toUsd(Number(amount || priceOf(picks[0][0])), currency, pricing.rates),
                weight: paddedWeight(Number(weight)),
                image: img ?? "",
                sourceUrl: source,
                variants: [picks[0][0]],
                country:
                  country === "Другая страна"
                    ? otherCountry.trim()
                    : country,
                sourceCurrency: currency,
                sourcePrice: priceOf(picks[0][0]),
                sourceReferencePrice: referencePrice,
                sourceShipping: sendShipping,
                sourceShippingCurrency: sendShippingCurrency,
                sourceShippingUsd: toUsd(
                  sendShipping,
                  sendShippingCurrency,
                  pricing.rates,
                ),
                sourceShippingEstimated: shippingEstimated,
                shippingKnown: true,
                boxedWeight: Number(weight),
                weightOrigin,
                weightBasis: weightBasis === "title" ? "estimate" : weightBasis,
                importedAt,
                sourceExpiresAt,
                // Only for a store Atlas does not read: the server then takes the customer's confirmed details (lib/importer/manual-fallback.ts).
                sourceManuallyConfirmed:sourceCheckStatus==='manual'&&manualConfirmed,
                 imageOrigin: importedAt ? tx("страница магазина","do‘kon sahifasi","store page") : tx("ручной ввод","qo‘lda kiritish","manual entry"),
                declarationDescription: declaration || undefined,
              };
              const note = comment.trim() || undefined;
              const action: CartAddAction = picks.length === 1
                ? { type: "cart-add", product: productFor(picks[0][0]), variant: picks[0][0], quantity: picks[0][1], note }
                : { type: "cart-add-many", items: picks.map(([label, quantity]) => ({ product: productFor(label), variant: label, quantity })), note };
              if (!ready) {
                // A guest's cart lives in this browser (redesign stage 6): the item goes there and the page stays, as for
                // a customer; it moves into the account at sign-in, where the server checks it with the store again.
                const here = window.location.pathname + window.location.search;
                if (canKeep) {
                  const lines = action.type === "cart-add" ? [{ product: action.product, variant: action.variant, quantity: action.quantity ?? 1 }] : action.items;
                  const kept = addToGuestCart(lines.map((line) => ({ ...line, note: action.note, href: here })));
                  if (kept.ok) { finishAdd(picks.length, units); return; }
                  if (kept.full) { setFormIssue(checkoutCopy[lang].guest.full); return; }
                  setCanKeep(false);
                }
                // This browser keeps nothing (private mode): sign in first; the add is sent once after it if it can be kept.
                savePendingCartAdd(browserStorage(), { action, returnTo: here, draftKey });
                window.location.assign(signInPath(here));
                return;
              }
              setAdding(true);
              const addSeq = loadSeq.current;
              const ok = await act(action);
              // The cart write may finish after another link has been opened. Finish its draft without touching the new form.
              if (addSeq !== loadSeq.current) {
                if (ok) markDraftDone(browserStorage(), draftKey);
                return;
              }
              // The cart keeps what is already there; the customer can add more from this or another link.
              if (ok) {
                finishAdd(picks.length, units);
              }
              // The store's price moved since this page loaded: load it again and keep the customer's choice.
              else if (lastActionError()?.code === "err_34") { reapply.current = currentChoices(); void load(requestedUrl || source); }
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setAdding(false);
            }
          }}
        >
          {/* The photos: 7 of 12 columns on wide screens, the full width above the details on phones. */}
          <div className="pd-media">
            {image ? <div className="pd-gallery"><ProductGallery product={previewProduct} images={images.length?images:[image]} activeImage={image} onImageChange={setImage} locale={lang} compact={inSheet}/></div>
              : checking ? <div className="pd-gallery lo-skel lo-skel-photo" aria-hidden="true"><PhotoWait label={tx("Загружаем фото","Suratlar yuklanmoqda","Loading photos")} /></div> : null}
          </div>
          {/* The decision: brand, name, one big sum in soum, the store price small, the choice, "Из чего сумма", trust. */}
          <div className="pd-info">
            <div className="pd-head">
              {brandLine || !checking
                ? <><p className="pd-brand">{plateBrand && <StoreBadge brand={plateBrand} size={28} official={Boolean(officialMark)} officialLabel={officialBadgeLabel(lang)} />}<span>{brandLine}</span>{officialMark && !officialOnMarketplace && <span className="sr-only">. {officialBadgeLabel(lang)}</span>}</p>{officialOnMarketplace && <p className="pd-official"><BadgeCheck size={15} aria-hidden="true" />{officialStoreText(officialOnMarketplace, lang).full}</p>}</>
                : <span className="lo-skel lo-skel-brand" aria-hidden="true" />}
              <div className="pd-name-row">
                <TitleTag id="lo-product-name" className="pd-title">{shownName || (checking ? <><span className="sr-only">{c.get}</span><span className="lo-skel lo-skel-title" aria-hidden="true" /></> : sourceCheckStatus === "manual" ? tx('Впишите данные товара','Tovar ma’lumotlarini kiriting','Enter the item details') : sourceCheckStatus === "failed" ? tx('Данные товара пока недоступны','Tovar ma’lumotlari hozircha mavjud emas','Item details are not available yet') : c.empty)}</TitleTag>
                {guestFavoriteId && <a className="find-save lo-save" href={loginPath(catalogItemHref("/catalog", guestFavoriteId))} aria-label={dc.signinToSave} title={dc.signinToSave} onClick={() => rememberPendingFavorite(catalogStorage(), guestFavoriteId)}><Heart size={20} aria-hidden="true" /></a>}
                {favoriteId && <button type="button" className={"find-save lo-save" + (favoriteSaved ? " saved" : "")} aria-pressed={favoriteSaved} aria-label={favoriteSaved ? dc.remove : dc.save} title={favoriteSaved ? dc.remove : dc.save} disabled={favoriteBusy} onClick={event => { popHeart(event.currentTarget, !favoriteSaved); void toggleFavorite(); }}><Heart size={20} strokeWidth={2} aria-hidden="true" /></button>}
                {currentCatalogSeed && shownName && <ShareButton title={shownName} path={productPath(currentCatalogSeed.id)} locale={lang} />}
              </div>
              {checking && <LoadStage url={requestedUrl || url} locale={lang} />}
              {checking && name && <p className="lo-note">{tx("Название и фото предварительные. Сверяем данные с магазином.", "Nom va surat dastlabki. Ma’lumotlarni do‘kon bilan tekshiryapmiz.", "The name and photo are preliminary. Checking details with the store.")}</p>}
              {(checking || heroTotal !== null) && <SumHero total={heroTotal} from={heroFrom} approx={Boolean(datedSums)} pending={checking} days={speedRange} locale={lang} id="pd-sum" />}
              {checking
                ? <p className="pd-usd">{lc.storePrice}: <span className="lo-skel lo-skel-price" aria-hidden="true" /></p>
                : sourceCheckStatus === "manual" && !(Number(amount) > 0) ? null : <p className="pd-usd lo-reveal">{lc.storePrice}: <b>{storePriceText}</b>{discount && <WasPrice was={discount.was} percent={discount.percent} format={sourceFormat} />}</p>}
              {/* Voltage of US appliances and the 100 ml rule for perfume and sprays (lib/market/product-cautions.ts, 16.12.2026). */}
              {!checking && name && productCautions({ name, country, facets: seed?.facets }).map((caution) => <p key={caution} className="lo-note" role="note"><Info size={16} aria-hidden="true" /><span>{productCautionText(caution, lang)}</span></p>)}
              {!checking && sourceCheckStatus === "failed" && <p className="lo-note warn" role="status"><AlertCircle size={16} aria-hidden="true" />{soldOutAtStore ? soldOutText : importProblem ? importProblem.text ?? tx('Не получилось загрузить автоматически — заполните вручную, мы проверим цену.','Avtomatik yuklab bo‘lmadi — qo‘lda to‘ldiring, narxni tekshiramiz.','We couldn’t load it automatically — fill it in by hand and we’ll check the price.') : tx('Автоматическая проверка не завершена. Сохранённые данные предварительные.','Avtomatik tekshirish tugamadi. Saqlangan ma’lumotlar taxminiy.','Automatic verification is incomplete. Saved details are preliminary.')}{!soldOutAtStore && importProblem?.known ? ' ' + ownerKnows : ''}</p>}
              {!checking && sourceCheckStatus === "failed" && !soldOutAtStore && quoteHref && <QuoteViaTelegram href={quoteHref} tx={tx}/>}
            </div>

            {awaitingCheck && <div className="pd-dated" role="note">
              <p><Info size={18} aria-hidden="true" /><span>{pd.datedNote(catalogCheckedAt ? new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ru-RU", { day: "2-digit", month: "2-digit", timeZone: "Asia/Tashkent" }).format(catalogCheckedAt) : "—")}</span></p>
              <button type="button" className="btn primary" onClick={checkDated}>{pd.checkPrice}<ArrowRight size={18} aria-hidden="true" /></button>
            </div>}
            {/* Colour tiles with photos and sizes are chosen right here (PR #82 tiles; no hop to another page). */}
          {checking ? <StoreCheck host={(() => { try { return new URL(source || url).hostname.replace(/^www\./, ""); } catch { return ""; } })()} locale={lang} /> : orderable && <section className="lo-variant pd-pick">
            <div className="field variant-matrix" data-order-variant tabIndex={-1}>
              <label htmlFor="variant">{c.variant}</label>
              {variants.length===1 ? <div className="single-variant-selection lo-single-option">
                <span><small>{k.onlyOption}</small><b>{variants[0].label==='Выбранный вариант'||variants[0].label==='Объявление eBay'?name||variants[0].label:variantColors.length===1&&!variants[0].size?describeSingleColorway(variantColors[0]).primary:variants[0].label}</b>{stockText(variants[0],k)&&<em className="lo-stock">{stockText(variants[0],k)}</em>}</span>
                <Stepper value={picked[variants[0].label]??1} max={maxFor(variants[0])} label={k.quantity} k={k} onChange={value=>setPickQuantity(variants[0].label,value)}/>
                {configSpecs}
                <input id="variant" value={variant} readOnly required className="sr-only" aria-label={c.variant}/>
              </div> : variants.length && (variantColors.length||variantSizes.length) ? <>
                {variantColors.length>0&&<div className={"variant-step"+(variantColors.length>1?" lo-colours-main":"")}><div className="vp-head"><b>{graphicsGroups?tx('Видеокарта','Videokarta','Graphics card'):variantColors.length===1?tx('Расцветка по ссылке','Havoladagi rang','Linked colorway'):c.color}</b>{(graphicsGroups||variantColors.length!==1)&&<span className={selectedColor||colourPeek?undefined:"vp-hint"}>{colourHeading}</span>}</div>{graphicsGroups?variantColors.length>1&&colourOptions:variantColors.length===1?<><div className="single-variant-selection"><span>{displayOptionValue(describeSingleColorway(variantColors[0]).primary, "color")}</span><small>{tx('Одна расцветка по этой ссылке','Bu havolada bitta rang varianti','One colorway in this link')}</small></div><p className="single-colorway-note">{tx('Для другого цвета нужна ссылка на соответствующий артикул магазина.','Boshqa rang uchun do‘kondagi tegishli artikl havolasi kerak.','Another color requires a link to its separate store item.')}</p>{describeSingleColorway(variantColors[0]).components.length>1&&<details className="single-colorway-source"><summary>{tx('Полное название расцветки в магазине','Do‘kondagi rangning to‘liq nomi','Full store colorway name')}</summary><span>{variantColors[0]}</span></details>}</>:colourOptions}{configSpecs}</div>}
                {(variantColors.length===0||selectedColor)&&!complexVariants&&variantSizes.length>0&&<div className="variant-step"><div className="vp-head"><b>{sizeHeading(variantSizeLabel||c.size,tilePrefix)}</b><span className={selectedSize?undefined:"vp-hint"}>{selectedSize?(sizeDisplay(selectedSize)):sizeStep?c.selectSize:c.selectVariant}</span></div>{(adidasSizes||nikeSizeSystem)&&<div className="variant-options lo-size-formats" role="group" aria-label={tx("Формат размера","O‘lcham formati","Size format")}><span className="lo-size-seg">{(["us","eu","uk","cm"] as const).map(format=><button type="button" key={format} aria-pressed={sizeFormat===format} onClick={()=>setSizeFormat(format)}>{format==="cm"?tx("СМ","SM","CM"):format.toUpperCase()}</button>)}</span>{nikeSizeSystem&&<button type="button" className="lo-size-help" aria-expanded={sizeChartOpen} aria-controls="nike-size-chart" aria-label={tx('Официальная таблица Nike: US → EU, UK и см','Rasmiy Nike jadvali: US → EU, UK va sm','Official Nike chart: US → EU, UK and cm')} title={tx('Таблица размеров Nike','Nike o‘lcham jadvali','Nike size chart')} onClick={()=>setSizeChartOpen(open=>!open)}><CircleHelp size={18} aria-hidden="true"/></button>}{adidasSizes&&<a className="lo-size-chart" href="https://www.adidas.com/us/help/size_charts/men-shoes" target="_blank" rel="noopener noreferrer">{tx("Таблица adidas","adidas jadvali","adidas chart")}<ExternalLink size={14} aria-hidden="true"/></a>}{sizeFormat==="cm"&&<small>{adidasSizes?tx("Длина стопы, см","Oyoq uzunligi, sm","Foot length, cm"):tx("CM/JP по таблице Nike","Nike jadvali bo‘yicha CM/JP","CM/JP by Nike's chart")}</small>}</div>}{sizeGroups.length>1?<div className="lo-size-groups">{sizeGroups.map(group=><div className="lo-size-group" key={group.fit||"regular"}><small>{group.fit||tx("Обычные","Oddiy","Regular")}</small><div className="variant-options sizes vp-chips" style={{"--vp-chip-ch":chipLength(group.sizes.map(item=>item.base??sizeTileLabel(sizeDisplay(item.size))))} as CSSProperties}>{group.sizes.map(item=>sizeTile(item.size,item.base))}</div></div>)}</div>:<div className="variant-options sizes vp-chips" style={{"--vp-chip-ch":chipLength(variantSizes.map(size=>sizeTileLabel(sizeDisplay(size))))} as CSSProperties}>{variantSizes.map(size=>sizeTile(size))}</div>}{nikeSizeSystem&&sizeChartOpen&&<div className="nike-size-guide" id="nike-size-chart">
                  {selectedNikeSize&&<p className="nike-selected-size">{tx('Выбранный размер','Tanlangan o‘lcham','Selected size')}: <strong>US {selectedNikeSize.us}</strong><span>EU {selectedNikeSize.eu}</span><span>UK {selectedNikeSize.uk}</span><span>CM/JP {selectedNikeSize.cmLabel}</span><span>{tx('Стопа','Oyoq','Foot')} {selectedNikeSize.footLengthCm===undefined?'—':selectedNikeSize.footLengthCm} {tx('см','sm','cm')}</span></p>}
                  <div className="nike-size-chart"><b>{tx('Официальная таблица Nike: US → EU, UK и см','Rasmiy Nike jadvali: US → EU, UK va sm','Official Nike chart: US → EU, UK and cm')}</b>
                    <p>{tx('Показаны размеры, найденные для этого товара. CM/JP — маркировка обуви Nike; длина стопы указана отдельно.','Bu tovar uchun topilgan o‘lchamlar ko‘rsatilgan. CM/JP — Nike poyabzali yorlig‘i; oyoq uzunligi alohida berilgan.','Shows sizes found for this item. CM/JP is Nike’s shoe-label size; foot length is listed separately.')}</p>
                    <div className="nike-size-chart-scroll" role="region" aria-label={tx('Таблица размеров Nike с прокруткой','Nike o‘lcham jadvali','Nike size chart')} tabIndex={0}><table><thead><tr><th scope="col">US</th><th scope="col">UK</th><th scope="col">EU</th><th scope="col">CM/JP</th><th scope="col">{tx('Стопа, см','Oyoq, sm','Foot, cm')}</th></tr></thead><tbody>{nikeSizeRows.map(row=><tr key={row.us}><th scope="row">{row.us}</th><td>{row.uk}</td><td>{row.eu}</td><td>{row.cmLabel}</td><td>{row.footLengthCm===undefined?'—':row.footLengthCm}</td></tr>)}</tbody></table></div>
                    <a className="nike-size-source" href={`https://www.nike.com/size-fit/${nikeSizeSystem==='women'?'womens':'mens'}-footwear`} target="_blank" rel="noopener noreferrer">{tx('Полная таблица на сайте Nike','To‘liq jadval Nike saytida','Full chart on Nike')} <ExternalLink size={14}/></a>
                  </div>
                </div>}</div>}
                {complexVariants&&variantsForColor.length>0&&optionPicker(variantsForColor)}
                {!complexVariants&&!variantColors.length&&!variantSizes.length&&optionPicker(variants)}
                <input id="variant" value={variant} readOnly required className="sr-only" aria-label={c.variant}/>
              </> : variants.length ? optionPicker(variants) : (
                <div className="lo-manual-option"><input id="variant" required maxLength={80} value={variant} aria-label={k.optionLabel} onChange={(e) => {setVariant(e.target.value);setChoiceNote("");setAdded(null)}} placeholder={k.optionPlaceholder}/><Stepper value={manualQuantity} max={10} label={k.quantity} k={k} onChange={setManualQuantity}/></div>
              )}
            </div>
            {goneOptions.length > 0 && <p className="lo-note warn" role="status"><AlertCircle size={16} aria-hidden="true" />{lc.optionGone(goneOptions)}</p>}
            {choiceNote && <p className="lo-note warn" role="status"><AlertCircle size={16} aria-hidden="true" />{choiceNote}</p>}
            {variants.length > 1 && <>
              <div className="lo-pick-mode">
                {/* One option is the default and needs no sentence; the hint shows only in the "several" mode (27 October 2026). */}
                {manyMode && <p className="lo-hint-line">{k.chooseOptions}</p>}
                <button type="button" className="lo-source-link" aria-pressed={manyMode} onClick={() => {
                  setFormIssue("");
                  if (!manyMode) { setMultiPick(true); return; }
                  // Back to one: the option touched last stays, with one piece.
                  setMultiPick(false);
                  setPicked(current => { const last = Object.keys(current).at(-1); return last ? { [last]: 1 } : {}; });
                }}>{!manyMode && <Plus size={16} aria-hidden="true"/>}{manyMode ? k.pickOne : k.pickMany}</button>
              </div>
              {/* The choice shows below even when it is one option, with a tick, so it is clear what is chosen; the
                  quantity appears in the "several" mode (owner, 12 October 2026). */}
              {picks.length > 0 && <ul className={"lo-picks" + (manyMode ? "" : " single")} aria-label={k.chosen}>{picks.map(([label, quantity]) => {
                const option = pickedVariant(label);
                const optionPrice = priceOf(label);
                const shown = pickText(option, label);
                return <li key={label}>
                  <Check className="lo-pick-tick" size={18} aria-hidden="true"/>
                  <span className="lo-pick-label"><b>{shown}</b><small>{[Number.isFinite(optionPrice) && optionPrice > 0 ? sourceFormat(optionPrice) : "", stockText(option, k)].filter(Boolean).join(" · ")}</small></span>
                  {manyMode && <Stepper value={quantity} max={maxFor(option)} label={`${k.quantity}: ${label}`} k={k} onChange={value => setPickQuantity(label, value)}/>}
                  <button type="button" className="lo-pick-remove" aria-label={`${k.removeOption}: ${label}`} onClick={() => { setFormIssue(""); setAdded(null); setPicked(current => { const next = { ...current }; delete next[label]; return next; }); }}><X size={16} aria-hidden="true"/></button>
                </li>;
              })}</ul>}
            </>}
            {variants.length > 0 && !variants.some(item => item.quantity !== undefined || item.quantityMoreThan !== undefined) && <p className="lo-hint-line muted lo-stock-hint">{variants.some(isStockUnconfirmed) ? k.stockCheckFirst : k.stockUnknown}</p>}
            {/* The comment sits right under the chosen options (owner, 12 October 2026). */}
            {/* Folded into one line until wanted: most orders need no comment (29 October 2026); a written one stays open. */}
            {commentOpen || comment ? <div className="lo-comment">
              <label htmlFor="order-comment"><b>{k.blocks.comment}</b><small>{k.commentHint}</small></label>
              <textarea id="order-comment" rows={2} maxLength={500} value={comment} placeholder={k.commentPlaceholder} autoFocus={commentOpen && !comment} onChange={(e) => setComment(e.target.value)} />
            </div> : <button type="button" className="lo-source-link lo-comment-open" aria-expanded={false} onClick={() => setCommentOpen(true)}><Plus size={16} aria-hidden="true" />{tx("Комментарий для Atlas", "Atlas uchun izoh", "Comment for Atlas")}</button>}
          </section>}

            {!checking && orderable && manualLayout && finishSheet()}
            {/* "Из чего сумма", open from the start: the same numbers the cart and the server work out. */}
            {checking ? <BillPlaceholder /> : previewSums && !nothingToChoose
              ? <SumBreakdown sums={previewSums} locale={lang} pricing={pricing} weightKg={previewWeight} speed={previewSpeed} customs={customsPreview?.product} />
              : fromSums && !nothingToChoose ? <><SumBreakdown sums={fromSums} locale={lang} pricing={pricing} speed={previewSpeed} /><p className="micro lo-from-note">{lc.fromNote}</p></>
              : datedSums ? <SumBreakdown sums={datedSums} locale={lang} pricing={pricing} speed={previewSpeed} />
              : awaitingCheck ? null : <p className="cabinet-empty pd-empty">{soldOutAtStore || nothingToChoose ? noStockText : picks.length ? lc.emptyTotal : sourceCheckStatus === "manual" && !variants.length ? lc.manualTotal : tx("Выберите вариант, и мы покажем итог.", "Variantni tanlang, jamini ko‘rsatamiz.", "Choose an option to see the total.")}</p>}
            {!checking && !nothingToChoose && customsPreview?.cartAfterAdd && <ProjectedCartDuty estimate={customsPreview.cartAfterAdd} pricing={pricing} locale={lang} />}
            {!checking && orderable && <TrustRow checked={trustChecked} locale={lang} />}
            {/* The add button on wide pages; phones and the catalog sheet use the bar pinned to the bottom. */}
            {!checking && orderable && <section className="lo-confirm pd-confirm">
            {formIssue && <p id="link-form-issue" className="basket-consent-error" role="alert">{formIssue}</p>}
            {sourceCheckStatus==='manual' ? <div className={"basket-consent" + (formIssue && !manualConfirmed ? " invalid" : "")}>
              <input id="manual-confirm" type="checkbox" {...issueProps('manual-confirm')} checked={manualConfirmed} onChange={(e) => { setManualConfirmed(e.target.checked); if (e.target.checked) setFormIssue(""); }} />
              <label htmlFor="manual-confirm">{tx('Я сверил название, цену, вариант и доставку со страницей магазина. Оператор Atlas сверит их с магазином перед выкупом.','Nomi, narxi, varianti va yetkazishni do‘kon sahifasi bilan solishtirdim. Atlas operatori xariddan oldin ularni do‘kon bilan solishtiradi.','I checked the name, price, option and shipping against the store page. An Atlas operator checks them with the store before buying.')}</label>
            </div> : sourceCheckStatus !== "verified" && sourceCheckStatus !== "catalog" ? <p className="micro" role="status">{tx("Atlas автоматически сверит цену, валюту и выбранный вариант перед добавлением в корзину.","Atlas savatga qo‘shishdan oldin narx, valyuta va tanlangan variantni avtomatik tekshiradi.","Atlas automatically checks the price, currency and selected option before adding it to your cart.")}</p> : null}
            <div className={"lo-cta-row" + (cartUnits ? " has-cart" : "")}>
            {nothingToChoose ? <button type="button" className="btn primary basket-cta" disabled>{noStockText}</button> : needsChoice ? <button type="button" className="btn primary basket-cta" onClick={focusChoice}>{nextChoiceText}</button> : <button className="btn primary basket-cta" disabled={addBusy || status==='loading'} aria-busy={addBusy || undefined}>{(addBusy || status==='loading') && <Loader2 className="spin" size={18} aria-hidden="true" />}{pendingAdd.sending ? lc.pending.sending : adding ? c.adding : isGuest && !canKeep ? lc.signinContinue : k.addOptions(Math.max(1, picks.length), Math.max(1, units))}{!addBusy && status!=='loading' && <ArrowRight size={18} aria-hidden="true" />}</button>}
            {cartUnits > 0 && <CartEntry count={cartUnits} label={cartLabel} compact />}
            </div>
            {/* For a guest, right under the button it explains: the item goes to the cart by itself after sign-in. */}
            {isGuest && <p className="lo-guest"><LogIn size={16} aria-hidden="true" /><span>{canKeep ? lc.guest : lc.guestNoKeep}</span></p>}
            </section>}
            {!checking && supportHref && <a className="btn secondary pd-telegram-help" href={supportHref} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} aria-hidden="true" />{launchCopy[lang].help}</a>}
          </div>
          {/* "О товаре" and "Доставка", stacked, no tabs: under the photos on wide screens, so neither column runs empty. */}
          <div className="pd-more">
            <DetailSection title={pd.about} id="pd-about">
              {aboutText ? <p className="pd-about-text">{aboutText}</p> : !checking && <p className="pd-about-text muted">{pd.noDescription}</p>}
              {/* Country, weight and store delivery are in "Данные для расчёта" under "Доставка": not repeated here. */}
              {(source || url) && <a className="lo-source-link pd-source" href={source || url} target="_blank" rel="noopener noreferrer">{c.original}<ExternalLink size={14} aria-hidden="true" /></a>}
            </DetailSection>
            <DetailSection title={pd.deliveryTitle} id="pd-delivery">
              {!checking && orderable && speedLine}
              {!checking && !nothingToChoose && customsPreview && <CustomsHow estimate={customsPreview.product} locale={lang} pricing={pricing} />}
              {!checking && orderable && !manualLayout && finishSheet()}
              <ul className="basket-assurance"><li><ShieldCheck size={16} aria-hidden="true" />{cc.summary.assurance}</li>{/* Trust next to the decision (storefront practice, owner 30 October 2026): only what the offer promises, each linked to its clause. */}<li><RotateCcw size={16} aria-hidden="true" /><a href="/legal#offer-cancel">{tx("До выкупа заказ можно отменить","Xariddan oldin buyurtmani bekor qilish mumkin","You can cancel before we buy it")}</a></li><li><PackageCheck size={16} aria-hidden="true" /><a href="/legal#offer-insurance">{tx("Условия компенсации за посылку","Jo‘natma uchun kompensatsiya shartlari","Parcel compensation terms")}</a></li>{/* Said once: "checked at HH:MM" by the price at the top, or "will check" above the button until then. */}{sourceCheckStatus === "manual" ? <li><Info size={16} aria-hidden="true" />{tx("Данные введены вами по странице магазина.","Ma’lumotlarni do‘kon sahifasi bo‘yicha o‘zingiz kiritdingiz.","You entered the details from the store page.")}</li> : sourceCheckStatus === "verified" && !checkedTime ? <li><ShieldCheck size={16} aria-hidden="true" />{checkedText}</li> : null}</ul>
            </DetailSection>
          </div>
        </form>
      )}

      {/* The total bar: over the bottom menu on phones (the page), at the foot of the catalog sheet on every screen. It
          stays put through the check, so the page does not jump when the price arrives. Its button has the same label
          and no arrow on every width, on the page and in the sheet: the sum has the room (owner, 2 November 2026). */}
      {(source || checking) && <div className={inSheet ? "pd-bar pd-bar-sheet" : "basket-sticky lo-sticky pd-bar" + (isGuest ? " guest" : "")} role="region" aria-label={lc.total}>
        {/* A dated card's sum is an estimate here as at the top: "≈" and its own label, never "К оплате". */}
        {/* No sum yet in the form (the price or another field still empty): the bar says what to fill in instead of «—»;
            its button submits and the form scrolls to the first missing field with its message (owner, 2 November 2026). */}
        {!checking && heroTotal === null && orderable && !nothingToChoose && !soldOutAtStore && !needsChoice && !awaitingCheck
          ? <div className="pd-bar-ask"><span>{k.lines.total}</span><strong>{name.trim() && !(Number(amount) > 0) ? tx("Укажите цену товара", "Tovar narxini kiriting", "Enter the item price") : tx("Заполните данные товара", "Tovar ma’lumotlarini to‘ldiring", "Fill in the item details")}</strong></div>
          : <div><span>{datedSums ? pd.approxTotal : heroFrom ? lc.fromLabel : k.lines.total}</span><strong>{checking ? <span className="lo-skel lo-skel-sum" aria-hidden="true" /> : heroTotal !== null ? (datedSums ? "≈ " : "") + formatSum(heroTotal, lang) : "—"}</strong></div>}
        {awaitingCheck ? <button type="button" className="btn primary" onClick={checkDated}>{pd.checkPrice}</button> : nothingToChoose || soldOutAtStore ? <button type="button" className="btn primary" disabled>{noStockText}</button> : needsChoice ? <button type="button" className="btn primary" onClick={focusChoice}>{nextChoiceText}</button> : <button type="submit" form="link-order-form" className="btn primary" disabled={checking || !orderable || addBusy || status==='loading'}>{(checking || addBusy || status==='loading') && <Loader2 className="spin" size={18} aria-hidden="true" />}{checking ? tx("Проверяем…", "Tekshiryapmiz…", "Checking…") : addBusy ? tx("Добавляем…", "Qo‘shilmoqda…", "Adding…") : isGuest && !canKeep ? lc.signinContinue : lc.addShort}</button>}
        {!inSheet && cartUnits > 0 && <CartEntry count={cartUnits} label={cartLabel} compact />}
      </div>}
    </div>
  );
}


/** While the store is being read: what is happening now, by elapsed time, with the store's name; a slow store says so
 *  instead of leaving the grey outline silent. Announced politely; gone as soon as the product is in. */
function LoadStage({ url, locale }: { url: string; locale: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Date.now() - started), 500);
    return () => window.clearInterval(timer);
  }, [url]);
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\d*\./, ''); } catch { /* no address yet */ }
  const t = (ru: string, uz: string, en: string) => locale === 'ru' ? ru : locale === 'en' ? en : uzText(locale as Locale, uz);
  const text = elapsed < 1500 ? t(`Открываем страницу ${host || 'магазина'}…`, `${host || 'Do‘kon'} sahifasini ochyapmiz…`, `Opening ${host || 'the store'}…`)
    : elapsed < 4000 ? t('Читаем цену, варианты и фото…', 'Narx, variantlar va suratlarni o‘qiyapmiz…', 'Reading the price, options and photos…')
    : elapsed < 9000 ? t('Магазин отвечает медленно — ещё несколько секунд', 'Do‘kon sekin javob bermoqda — yana bir necha soniya', 'The store is slow to answer — a few more seconds')
    : t('Почти готово: последняя проверка', 'Deyarli tayyor: oxirgi tekshiruv', 'Almost there: one last check');
  return <p className="lo-load-stage" role="status" aria-live="polite"><Loader2 className="spin" size={14} aria-hidden="true" />{text}</p>;
}
