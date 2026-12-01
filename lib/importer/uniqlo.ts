import type { Extracted, ProductCategory, ProductVariant } from './extract.ts';

/**
 * UNIQLO Japan (www.uniqlo.com/jp/ja/products/E482177-000/00?colorDisplayCode=09&sizeDisplayCode=004). The page is a
 * 1.2 MB React shell; the storefront itself loads the product from its own public commerce API on the same host:
 * `…/price-groups/<pg>` gives the name, colours, sizes, photos and the price of every colour/size (l2), and `…/l2s`
 * with `withStocks=true` gives the stock of each l2. No session, no key (checked 30.11.2026). The link's colour, size
 * and (for trousers) length codes pick one l2; its own price is the quote, in yen.
 */
type Rec = Record<string, unknown>;
type Helpers = {
  safeImage: (value: unknown, base: string) => string | undefined;
  inferCategory: (title: string, brand: string) => ProductCategory;
  declarationFor: (category: ProductCategory, title: string, brand: string) => string;
};

const MAX_VARIANTS = 160;
/** Storefronts whose currency is fixed by the path (the US site is still read from its page, see merchant-options). */
const locales: Record<string, {currency: string; country: string}> = {
  jp: {currency: 'JPY', country: 'Япония'},
};

const record = (value: unknown): Rec => value && typeof value === 'object' && !Array.isArray(value) ? value as Rec : {};
const text = (value: unknown, max = 160) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const money = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10_000_000 ? Math.round(value * 100) / 100 : undefined;

export function uniqloRequest(url: URL) {
  if (url.hostname.replace(/^www\./, '').toLowerCase() !== 'uniqlo.com') return undefined;
  const match = url.pathname.match(/^\/([a-z]{2})\/([a-z]{2})\/products\/(E\d{6}-\d{3})\/(\d{2})\/?$/i);
  const country = match?.[1].toLowerCase();
  if (!match || !country || !locales[country]) return undefined;
  const [, , language, productId, priceGroup] = match;
  const base = `https://www.uniqlo.com/${country}/api/commerce/v5/${language.toLowerCase()}/products/${productId.toUpperCase()}/price-groups/${priceGroup}`;
  const one = (key: string) => { const values = url.searchParams.getAll(key); return values.length === 1 ? values[0] : values.length ? null : undefined; };
  return {
    product: new URL(`${base}?httpFailure=true`),
    stock: new URL(`${base}/l2s?withPrices=true&withStocks=true&includePreviousPrice=false&httpFailure=true`),
    productId: productId.toUpperCase(),
    // undefined — the link does not name it; null — it names it more than once (never guessed).
    color: one('colorDisplayCode'), size: one('sizeDisplayCode'), length: one('pldDisplayCode'),
    ...locales[country],
  };
}

function priceOf(prices: unknown, currency: string) {
  const base = record(record(prices).base), promo = record(record(prices).promo);
  if (text(record(base.currency).code, 3) !== currency) return undefined;
  const regular = money(base.value);
  const sale = text(record(promo.currency).code, 3) === currency ? money(promo.value) : undefined;
  const current = sale ?? regular;
  return current ? {current, regular: regular && regular > current ? regular : undefined} : undefined;
}

export function extractUniqlo(productPayload: unknown, stockPayload: unknown, sourceUrl: string, request: NonNullable<ReturnType<typeof uniqloRequest>>, helpers: Helpers): Extracted | undefined {
  const product = record(record(productPayload).result);
  if (text(product.productId, 20) !== request.productId) return undefined;
  const title = text(product.name, 140);
  const l2s = (Array.isArray(product.l2s) ? product.l2s : []).map(record).filter(l2 => text(l2.l2Id, 20) && text(record(l2.color).displayCode, 6));
  if (!title || !l2s.length) return undefined;
  const stocks = record(record(record(stockPayload).result).stocks);
  const images = record(product.images), main = record(images.main);
  const sub = (Array.isArray(images.sub) ? images.sub : []).map(record);
  const gallery = (colorCode: string) => [...new Set([record(main[colorCode]).image, ...sub.filter(image => !image.colorCode || image.colorCode === colorCode).map(image => image.image)]
    .map(value => helpers.safeImage(value, sourceUrl)).filter((value): value is string => Boolean(value)))].slice(0, 12);
  const colorName = (l2: Rec) => text(record(l2.color).name, 60);
  const lengthName = (l2: Rec) => { const name = text(record(l2.pld).name, 30); return name && name !== '-' ? name : ''; };
  const sizeName = (l2: Rec) => [text(record(l2.size).name, 30), lengthName(l2)].filter(Boolean).join(' / ');
  const variants: ProductVariant[] = [];
  for (const l2 of l2s) {
    if (variants.length >= MAX_VARIANTS || l2.sales === false) continue;
    const code = text(record(l2.color).displayCode, 6), stock = record(stocks[text(l2.l2Id, 20)]);
    const status = text(stock.statusCode, 20), color = colorName(l2), size = sizeName(l2);
    const known = ['IN_STOCK', 'LOW_STOCK', 'STOCK_OUT'].includes(status);
    variants.push({
      id: text(l2.l2Id, 20), productId: request.productId, colorId: code,
      options: [...(color ? [{name: 'Color', value: color}] : []), ...(size ? [{name: 'Size', value: size}] : [])],
      ...(color ? {color} : {}), ...(size ? {size, sizeLabel: 'Size'} : {}),
      label: [color, size].filter(Boolean).join(' · ') || title,
      available: known ? status !== 'STOCK_OUT' : true, availabilityKnown: known,
      price: priceOf(l2.prices, request.currency)?.current,
      image: gallery(code)[0],
    });
  }
  const representative = text(record(record(product.representative).color).displayCode, 6);
  const colorCode = request.color === undefined ? representative : request.color;
  const ofColor = colorCode ? l2s.filter(l2 => text(record(l2.color).displayCode, 6) === colorCode) : [];
  const warnings = ['Цена, размеры и наличие — из открытых данных UNIQLO на момент проверки.', 'Доставка магазина не опубликована — проверьте её перед заказом.', 'Вес с упаковкой нужно проверить.'];
  // The link's length (pld) narrows the size when the trousers come in several; one length is that length.
  const lengths = (l2: Rec) => request.length ? text(record(l2.pld).displayCode, 6) === request.length : true;
  const matching = request.size === undefined || request.size === null ? [] : ofColor.filter(l2 => text(record(l2.size).displayCode, 6) === request.size && lengths(l2));
  const selected = matching.length === 1 ? matching[0] : undefined;
  if (!ofColor.length) warnings.push('UNIQLO не подтвердил цвет из ссылки. Выберите цвет вручную.');
  else if (request.size !== undefined && !selected) warnings.push('Размер из ссылки UNIQLO не найден. Выберите размер вручную.');
  else if (selected && record(stocks[text(selected.l2Id, 20)]).statusCode === 'STOCK_OUT') warnings.push('Выбранный размер сейчас не в наличии у UNIQLO. Выберите другой цвет или размер.');
  // No size in the link: the colour's price when all its sizes cost the same; otherwise the customer picks the size.
  const colorPrices = ofColor.map(l2 => priceOf(l2.prices, request.currency));
  const uniform = request.size === undefined && colorPrices.length && colorPrices.every(price => price && price.current === colorPrices[0]?.current && price.regular === colorPrices[0]?.regular) ? colorPrices[0] : undefined;
  const price = selected ? priceOf(selected.prices, request.currency) : uniform;
  const photos = ofColor.length ? gallery(colorCode ?? '') : gallery(representative);
  const breadcrumbs = record(product.breadcrumbs);
  const categoryText = [title, ...['gender', 'class', 'category'].map(key => text(record(breadcrumbs[key]).name, 40))].join(' ');
  const category = helpers.inferCategory(categoryText, 'UNIQLO');
  const colours = [...new Map(l2s.map(l2 => [text(record(l2.color).displayCode, 6), colorName(l2)])).entries()];
  return {
    variantScope: 'group', groupId: request.productId,
    variantsComplete: variants.length === l2s.length && variants.every(variant => variant.availabilityKnown && variant.price !== undefined),
    sku: request.productId, title, brand: 'UNIQLO', category,
    declarationDescription: helpers.declarationFor(category, title, 'UNIQLO'),
    image: photos[0], images: photos,
    colorwayImages: colours.map(([colorId, color]) => ({colorId, color, images: gallery(colorId)})).filter(item => item.color && item.images.length),
    ...(ofColor.length ? {selectedVariantColor: colorName(ofColor[0])} : {}),
    ...(selected ? {selectedVariantId: text(selected.l2Id, 20)} : {}),
    price: price?.current, ...(price?.regular ? {referencePrice: price.regular} : {}),
    currency: request.currency, variants, country: request.country, warnings, sourceUrl,
    method: 'UNIQLO public product data',
  };
}
