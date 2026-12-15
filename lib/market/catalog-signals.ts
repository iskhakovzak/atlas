import { storeOrderShippingUsd, storeShippingRule, type Pricing } from './domain.ts';
import { formatPriceUsd, formatSum, formatUsd, ruPlural } from './format.ts';
import { storeLabel, type CatalogItem } from './catalog-query.ts';
import type { Locale } from './i18n.ts';
import {toCyrillic,withCyrillic} from './uz-cyrl.ts';
import { compactSum } from './catalog-copy.ts';

/**
 * The chips of a catalog card: at most two, at most one of them coloured (mint for a win), the other neutral. Pure: the card only renders the result.
 */
export type Signal = {
  kind: 'parcel' | 'limit' | 'free-shipping' | 'stale' | 'cart' | 'sizes' | 'stock';
  tone: 'mint' | 'neutral';
  text: string;
  hint?: string;
  /** The part of `text` set in bold (the parcel saving's sum), in the same script as the text. */
  strong?: string;
};

export type SignalContext = {
  locale: Locale;
  pricing: Pricing;
  /** What the product adds to a parcel of its store already in the cart (`parcelExtra`), null without one. */
  parcel: { store: string; extra: number } | null;
  /** The product (same id and source URL) is already in the cart. */
  inCart: boolean;
  /** A signed-in customer whose allowance Atlas can count. */
  member: boolean;
  /** USD the member can still import duty-free this month after counted orders (and the cart, when the caller subtracts it); null for a guest. */
  remainingUsd: number | null;
  /** The full monthly duty-free allowance ($200): the guest limit and the figure in "within the $200 allowance". */
  dutyLimitUsd: number;
};

const copy = /*@__PURE__*/withCyrillic({
  ru: {
    parcel: (save: string) => `Одной посылкой дешевле на ${save}`,
    parcelSum: (save: string) => save,
    parcelHint: (extra: string, alone: string, store: string) => `В корзине уже есть товар из ${store}. Этот поедет вместе с ним одной посылкой, поэтому доставка дешевле: к корзине добавится ${extra}, а не ${alone}.`,
    limit: (limit: string) => `В лимите ${limit}`,
    limitHint: 'По вашим заказам в Atlas за этот месяц; оценка, пошлину считает таможня при ввозе.',
    freeShipping: 'Доставка магазина бесплатно',
    freeShippingHint: (freeFrom: string) => `Доставка до склада бесплатна при заказе из этого магазина от ${freeFrom}.`,
    freeShippingAlways: 'Этот магазин доставляет до склада бесплатно при любой сумме.',
    cart: 'Уже в корзине',
    stale: 'Сверим перед заказом',
    staleHint: 'Цена на дату снимка',
    stock: (count: number) => `Осталось ${count} шт. · eBay`,
    stockHint: 'Остаток по данным магазина на момент проверки.',
    sizes: (count: number) => `${count} ${ruPlural(count, ['размер', 'размера', 'размеров'])}`,
    sizesHint: 'По списку размеров магазина; выбранный размер Atlas сверит при добавлении в корзину.',
  },
  uz: {
    parcel: (save: string) => `Bitta posilkada ${save} arzon`,
    parcelSum: (save: string) => save,
    parcelHint: (extra: string, alone: string, store: string) => `Savatda ${store} tovari bor. Bu tovar u bilan bitta posilkada boradi, shuning uchun yetkazish arzonroq: savatga ${alone} emas, ${extra} qo‘shiladi.`,
    limit: (limit: string) => `${limit} limit ichida`,
    limitHint: 'Shu oydagi Atlas buyurtmalaringiz bo‘yicha; taxminiy, bojni olib kirishda bojxona hisoblaydi.',
    freeShipping: 'Do‘kon yetkazishi bepul',
    freeShippingHint: (freeFrom: string) => `Shu do‘kondan ${freeFrom} yoki qimmatroq buyurtmada omborgacha yetkazish bepul.`,
    freeShippingAlways: 'Bu do‘kon omborgacha istalgan summada bepul yetkazadi.',
    cart: 'Savatda bor',
    stale: 'Buyurtmadan oldin tekshiramiz',
    staleHint: 'Narx snapshot sanasiga',
    stock: (count: number) => `${count} dona qoldi · eBay`,
    stockHint: 'Qoldiq — tekshiruv paytidagi do‘kon ma’lumoti.',
    sizes: (count: number) => `${count} ta o‘lcham`,
    sizesHint: 'Do‘kon o‘lchamlari ro‘yxati bo‘yicha; tanlangan o‘lchamni Atlas savatga qo‘shishda tekshiradi.',
  },
  en: {
    parcel: (save: string) => `${save} cheaper in one parcel`,
    parcelSum: (save: string) => save,
    parcelHint: (extra: string, alone: string, store: string) => `Your cart already has an item from ${store}. This one ships with it in one parcel, so delivery costs less: ${extra} is added to your cart, not ${alone}.`,
    limit: (limit: string) => `Within the ${limit} allowance`,
    limitHint: 'Based on your Atlas orders this month; an estimate, customs assesses duty on import.',
    freeShipping: 'Free store delivery',
    freeShippingHint: (freeFrom: string) => `Delivery to the warehouse is free on orders of ${freeFrom} or more from this store.`,
    freeShippingAlways: 'This store delivers to the warehouse free at any total.',
    cart: 'Already in your cart',
    stale: 'Checked before you order',
    staleHint: 'Price as of the snapshot date',
    stock: (count: number) => `${count} left · eBay`,
    stockHint: 'Stock as the store reported it at the last check.',
    sizes: (count: number) => `${count} sizes`,
    sizesHint: 'From the store’s size list; Atlas checks the chosen size when you add it to the cart.',
  },
}) satisfies Record<Locale, unknown>;

/**
 * One coloured chip at most, then one neutral chip; never more than two.
 * Mint priority: the shared parcel, the allowance, free store delivery. Neutral priority: in the
 * cart, an unconfirmed price, eBay stock, the number of sizes.
 */
export function signalsFor(item: CatalogItem, ctx: SignalContext): Signal[] {
  const c = copy[ctx.locale];
  const { product, usd } = item;
  const fmt = (sum: number) => formatSum(sum, ctx.locale);
  const member = ctx.member && ctx.remainingUsd !== null;
  // No "over the allowance" chip (owner, 30 October 2026): duty is chosen in the cart, a warning on the card only scares.
  let coloured: Signal | null = null;

  // The shared parcel is said as a saving (owner, 2 November 2026: "+223 817 сум" read as a surcharge): how much cheaper
  // the item is in one parcel with the same store's cart than on its own; no chip when it saves nothing. Said in full,
  // «Одной посылкой дешевле на 114 тыс.», with the sum in bold (`strong`).
  if (!coloured && ctx.parcel && item.costs && Number.isFinite(ctx.parcel.extra)) {
    const extra = Math.max(0, ctx.parcel.extra), save = item.costs.total - extra;
    // Uzbek Cyrillic: the sum is an argument of the copy, which keeps arguments as passed, so it is written in Cyrillic here.
    const latinSum = compactSum(save, ctx.locale === 'ru' || ctx.locale === 'en' ? ctx.locale : 'uz'), sum = ctx.locale === 'oz' ? toCyrillic(latinSum) : latinSum;
    if (save >= 1000) coloured = { kind: 'parcel', tone: 'mint', text: c.parcel(sum), strong: c.parcelSum(sum), hint: c.parcelHint(fmt(extra), fmt(item.costs.total), storeLabel(ctx.parcel.store, ctx.locale)) };
  }
  if (!coloured && member && usd !== undefined && item.fresh && usd <= ctx.remainingUsd! + 1e-9) {
    coloured = { kind: 'limit', tone: 'mint', text: c.limit(formatUsd(ctx.dutyLimitUsd, ctx.locale)), hint: c.limitHint };
  }
  if (!coloured && usd !== undefined && product.sourceUrl && storeOrderShippingUsd(usd, ctx.pricing, product) === 0) {
    // The store's own threshold (store-shipping.ts), else the operator's.
    const rule = storeShippingRule(ctx.pricing, product);
    coloured = { kind: 'free-shipping', tone: 'mint', text: c.freeShipping, hint: rule.freeFromUsd ? c.freeShippingHint(formatPriceUsd(rule.freeFromUsd, ctx.locale)) : c.freeShippingAlways };
  }

  const neutral: Signal[] = [];
  if (ctx.inCart) neutral.push({ kind: 'cart', tone: 'neutral', text: c.cart });
  if (!item.fresh) neutral.push({ kind: 'stale', tone: 'neutral', text: c.stale, hint: c.staleHint });
  if (product.stockSource === 'ebay' && product.stockQuantity !== undefined && product.stockQuantity > 0 && product.stockQuantity <= 10) {
    neutral.push({ kind: 'stock', tone: 'neutral', text: c.stock(product.stockQuantity), hint: c.stockHint });
  }
  if (item.fresh && item.sizes.length >= 2) neutral.push({ kind: 'sizes', tone: 'neutral', text: c.sizes(item.sizes.length), hint: c.sizesHint });

  return coloured ? [coloured, ...neutral.slice(0, 1)] : neutral.slice(0, 2);
}
