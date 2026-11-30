import type { Extracted, ProductCategory, ProductVariant } from './extract.ts';

/**
 * H&M (www2.hm.com/<locale>/productpage.<article>.html). The product page sits behind Akamai: plain server requests
 * get 403 and only the Tashkent gateway's desktop Chrome reads it, in 4-14 s and not every time (gateway log,
 * 30 November 2026). H&M's own storefront search service (api.hm.com, the JSON its listing pages load in the browser)
 * answers the same public data without the wall: asked for the 7-digit product code, it returns every colour article
 * of the product with its name, prices, photos and the size list with a stock signal. One request, no session, no
 * key. Only hits whose article starts with the linked product code are used; the linked article must be among them.
 */
type Rec = Record<string, unknown>;
type Helpers = {
  safeImage: (value: unknown, base: string) => string | undefined;
  inferCategory: (title: string, brand: string) => ProductCategory;
  declarationFor: (category: ProductCategory, title: string, brand: string) => string;
};

export const hmApiHost = 'api.hm.com';
const MAX_VARIANTS = 160;
/** Storefront locales whose currency is fixed by the locale itself (not by the visitor's address). */
const locales: Record<string, {currency: string; symbol: string; country: string}> = {
  en_us: {currency: 'USD', symbol: '$', country: 'США'},
  en_gb: {currency: 'GBP', symbol: '£', country: 'Великобритания'},
  de_de: {currency: 'EUR', symbol: '€', country: 'Германия'},
  fr_fr: {currency: 'EUR', symbol: '€', country: 'Франция'},
  es_es: {currency: 'EUR', symbol: '€', country: 'Испания'},
  it_it: {currency: 'EUR', symbol: '€', country: 'Италия'},
  nl_nl: {currency: 'EUR', symbol: '€', country: 'Нидерланды'},
};

const record = (value: unknown): Rec | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Rec : undefined;
const text = (value: unknown, max = 160) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const money = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 100_000 ? Math.round(value * 100) / 100 : undefined;

export function hmRequest(url: URL) {
  if (!/^(?:www2?\.)?hm\.com$/i.test(url.hostname)) return undefined;
  const match = url.pathname.match(/^\/([a-z]{2}_[a-z]{2})\/productpage\.(\d{10})\.html$/i);
  const locale = match?.[1].toLowerCase();
  if (!match || !locale || !locales[locale]) return undefined;
  const article = match[2];
  const api = new URL(`https://${hmApiHost}/search-services/v1/${locale}/search/resultpage`);
  api.search = new URLSearchParams({touchPoint: 'desktop', query: article.slice(0, 7), page: '1', pageSize: '36'}).toString();
  return {api, article, locale, ...locales[locale]};
}

/** The current price (red = sale) and, when higher, the regular (white) one; member-only prices are left out. */
function pricesOf(hit: Rec, symbol: string) {
  const list = Array.isArray(hit.prices) ? hit.prices.map(record).filter((item): item is Rec => Boolean(item)) : [];
  // The formatted price must carry the locale's currency sign, so a price in another currency is never taken.
  const pick = (type: string) => list.find(item => item.priceType === type && text(item.formattedPrice, 40).includes(symbol));
  const current = money(pick('redPrice')?.price) ?? money(pick('whitePrice')?.price);
  const regular = money(pick('whitePrice')?.price);
  return current ? {current, regular: regular && regular > current ? regular : undefined} : undefined;
}

function imagesOf(hit: Rec, sourceUrl: string, helpers: Helpers) {
  const sources = [hit.productImage, hit.modelImage, ...(Array.isArray(hit.images) ? hit.images.map(image => record(image)?.url) : [])];
  return [...new Set(sources.map(src => helpers.safeImage(src, sourceUrl)).filter((value): value is string => Boolean(value)))].slice(0, 12);
}

export function extractHm(payload: unknown, sourceUrl: string, request: NonNullable<ReturnType<typeof hmRequest>>, helpers: Helpers): Extracted | undefined {
  const hits = record(record(payload)?.searchHits)?.productList;
  if (!Array.isArray(hits)) return undefined;
  const base = request.article.slice(0, 7);
  const articles = hits.map(record).filter((hit): hit is Rec => Boolean(hit && /^\d{10}$/.test(text(hit.id, 12)) && text(hit.id, 12).startsWith(base)));
  const selected = articles.find(hit => text(hit.id, 12) === request.article);
  if (!selected) return undefined;
  const title = text(selected.productName, 140);
  const price = pricesOf(selected, request.symbol);
  if (!title || !price) return undefined;
  const brand = text(selected.brandName, 60) || 'H&M';
  const origin = new URL(sourceUrl).origin;
  const variants: ProductVariant[] = [];
  let truncated = false;
  for (const hit of [selected, ...articles.filter(hit => hit !== selected)]) {
    const id = text(hit.id, 12);
    const color = text(hit.colorName, 60) || undefined;
    const hitPrice = pricesOf(hit, request.symbol);
    const images = imagesOf(hit, sourceUrl, helpers);
    const page = `${origin}/${request.locale}/productpage.${id}.html`;
    const sizes = Array.isArray(hit.sizes) ? hit.sizes.map(record).filter((size): size is Rec => Boolean(size && text(size.label, 30))) : [];
    const rows = sizes.length ? sizes : [undefined];
    for (const size of rows) {
      if (variants.length >= MAX_VARIANTS) { truncated = true; break; }
      const label = size ? text(size.label, 30) : undefined;
      const stock = size ? size.stock : undefined;
      const known = size ? typeof stock === 'number' : typeof record(hit.availability)?.stockState === 'string';
      const available = size ? typeof stock === 'number' && stock > 0 : record(hit.availability)?.stockState === 'Available';
      variants.push({
        id: size ? `${id}${text(size.id, 6)}` : id,
        productId: base,
        colorId: id,
        sourceUrl: page,
        options: [...(color ? [{name: 'Color', value: color}] : []), ...(label ? [{name: 'Size', value: label}] : [])],
        ...(color ? {color} : {}),
        ...(label ? {size: label} : {}),
        label: [color, label].filter(Boolean).join(' · ') || title,
        available,
        availabilityKnown: known,
        price: hitPrice?.current,
        ...(hitPrice?.regular ? {compareAtPrice: hitPrice.regular} : {}),
        image: images[0],
        ...(images.length ? {images} : {}),
      });
    }
  }
  const gallery = imagesOf(selected, sourceUrl, helpers);
  const category = helpers.inferCategory(`${title} ${text(selected.mainCatCode, 80).replace(/_/g, ' ')}`, brand);
  const selectedColor = text(selected.colorName, 60) || undefined;
  const warnings = [
    'Цена, размеры и наличие — из открытых данных поиска H&M на момент проверки.',
    'Доставка магазина не опубликована — проверьте её перед заказом.',
    'Вес с упаковкой нужно проверить.',
  ];
  if (!variants.some(variant => variant.colorId === request.article && variant.available)) warnings.push('Цвет из ссылки сейчас не в наличии. Выберите другой цвет или размер.');
  return {
    variantScope: 'group',
    groupId: base,
    variantsComplete: !truncated && variants.every(variant => variant.availabilityKnown && variant.price !== undefined),
    sku: request.article,
    title,
    brand,
    category,
    declarationDescription: helpers.declarationFor(category, title, brand),
    image: gallery[0],
    images: gallery,
    colorwayImages: articles.map(hit => ({colorId: text(hit.id, 12), color: text(hit.colorName, 60), images: imagesOf(hit, sourceUrl, helpers)})).filter(item => item.color && item.images.length),
    ...(selectedColor ? {selectedVariantColor: selectedColor} : {}),
    price: price.current,
    ...(price.regular ? {referencePrice: price.regular} : {}),
    currency: request.currency,
    variants,
    country: request.country,
    warnings,
    sourceUrl,
    method: 'H&M public product data',
  };
}
