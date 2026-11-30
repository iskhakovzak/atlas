import {declarationFor, inferProductCategory, safeImage, type Extracted, type ProductVariant} from './extract.ts';
import {safeVariantSourceUrl} from './variant-normalization.ts';
import {publicJsonAssignment} from './public-state.ts';
import {readableBrand} from './brand-name.ts';

// Public Ajax endpoints only; no customer session, admin token or checkout access.
export const shopifyStoreRoots = [
  'shop.simon.com',
  'allbirds.com', 'kyliecosmetics.com', 'colourpop.com', 'fashionnova.com', 'stevemadden.com', 'bombas.com', 'anker.com', 'gymshark.com',
  'aloyoga.com', 'rarebeauty.com', 'rhodeskin.com', 'glossier.com', 'summerfridays.com', 'fentybeauty.com',
  'kith.com', 'cncpts.com', 'sneakersnstuff.com', 'satechi.com', 'satechi.net', 'spigen.com',
  '3ina.com', 'bluebananabrand.com', 'footdistrict.com', 'nakedcph.com', 'nude-project.com', 'pdpaola.com', 'saigucosmetics.com', 'scalperscompany.com',
  'representclo.com', 'us.ohpolly.com', 'ohpolly.com', 'tower28beauty.com', 'meritbeauty.com', 'goodamerican.com', 'kosas.com', 'fahertybrand.com',
  'maccosmetics.com', 'morphe.com', 'tartecosmetics.com',
] as const;

export const hasEnhancedStoreImport = (root: string) =>
  shopifyStoreRoots.some(store => store === root);

const categoryByStore: Record<string, ReturnType<typeof inferProductCategory>> = {
  'allbirds.com': 'Обувь', 'stevemadden.com': 'Обувь', 'kith.com': 'Обувь', 'cncpts.com': 'Обувь', 'sneakersnstuff.com': 'Обувь',
  'kyliecosmetics.com': 'Красота и уход', 'colourpop.com': 'Красота и уход', 'rarebeauty.com': 'Красота и уход', 'rhodeskin.com': 'Красота и уход',
  'glossier.com': 'Красота и уход', 'summerfridays.com': 'Красота и уход', 'fentybeauty.com': 'Красота и уход',
  'fashionnova.com': 'Одежда', 'bombas.com': 'Одежда', 'gymshark.com': 'Одежда', 'aloyoga.com': 'Одежда',
  'anker.com': 'Электроника', 'satechi.com': 'Электроника', 'satechi.net': 'Электроника', 'spigen.com': 'Электроника',
  'footdistrict.com': 'Обувь', 'nakedcph.com': 'Обувь',
  'nude-project.com': 'Одежда', 'scalperscompany.com': 'Одежда', 'bluebananabrand.com': 'Одежда', 'representclo.com': 'Одежда', 'us.ohpolly.com': 'Одежда', 'ohpolly.com': 'Одежда', 'goodamerican.com': 'Одежда', 'fahertybrand.com': 'Одежда',
  '3ina.com': 'Красота и уход', 'saigucosmetics.com': 'Красота и уход', 'tower28beauty.com': 'Красота и уход', 'meritbeauty.com': 'Красота и уход', 'kosas.com': 'Красота и уход',
  'pdpaola.com': 'Аксессуары',
};

const countryByStore: Record<string, {code: string; name: string}> = {
  'shop.simon.com': {code:'US',name:'США'},
  '3ina.com': {code:'ES',name:'Испания'}, 'bluebananabrand.com': {code:'ES',name:'Испания'}, 'footdistrict.com': {code:'ES',name:'Испания'},
  'nude-project.com': {code:'ES',name:'Испания'}, 'pdpaola.com': {code:'ES',name:'Испания'}, 'saigucosmetics.com': {code:'ES',name:'Испания'}, 'scalperscompany.com': {code:'ES',name:'Испания'},
  'nakedcph.com': {code:'DK',name:'Дания'}, 'representclo.com': {code:'GB',name:'Великобритания'},
  'us.ohpolly.com': {code:'US',name:'США'}, 'ohpolly.com': {code:'GB',name:'Великобритания'}, 'tower28beauty.com': {code:'US',name:'США'}, 'meritbeauty.com': {code:'US',name:'США'}, 'goodamerican.com': {code:'US',name:'США'}, 'kosas.com': {code:'US',name:'США'}, 'fahertybrand.com': {code:'US',name:'США'},
  'allbirds.com': {code:'US',name:'США'}, 'kyliecosmetics.com': {code:'US',name:'США'}, 'colourpop.com': {code:'US',name:'США'}, 'fashionnova.com': {code:'US',name:'США'},
  'stevemadden.com': {code:'US',name:'США'}, 'bombas.com': {code:'US',name:'США'}, 'anker.com': {code:'US',name:'США'}, 'gymshark.com': {code:'US',name:'США'},
  'aloyoga.com': {code:'US',name:'США'}, 'rarebeauty.com': {code:'US',name:'США'}, 'rhodeskin.com': {code:'US',name:'США'}, 'glossier.com': {code:'US',name:'США'},
  'summerfridays.com': {code:'US',name:'США'}, 'fentybeauty.com': {code:'US',name:'США'}, 'kith.com': {code:'US',name:'США'}, 'cncpts.com': {code:'US',name:'США'},
  'satechi.com': {code:'US',name:'США'}, 'satechi.net': {code:'US',name:'США'}, 'spigen.com': {code:'US',name:'США'},
};

const countryNames: Record<string, string> = {
  US:'США', GB:'Великобритания', ES:'Испания', DK:'Дания', DE:'Германия', FR:'Франция', IT:'Италия',
  CA:'Канада', AU:'Австралия', AE:'ОАЭ', TR:'Турция', JP:'Япония', KR:'Южная Корея', RO:'Румыния',
};

function storefrontCountry(source: URL) {
  const localeCode = source.pathname.match(/^\/[a-z]{2}-([a-z]{2})(?:\/|$)/i)?.[1].toUpperCase();
  if (localeCode && countryNames[localeCode]) return {code: localeCode, name: countryNames[localeCode]};
  return countryByStore[storeRoot(source.hostname)];
}

const storeRoot = (hostname: string) => hostname.toLowerCase().replace(/^www\./, '');

export function shopifyEndpoints(source: URL) {
  if (!shopifyStoreRoots.some(root => source.hostname === root || source.hostname === `www.${root}`)) return;
  return shopifyProductEndpoints(source);
}

/** The public `/products/<handle>.js` and `/cart.js` of any storefront URL shaped like a Shopify product page. */
export function shopifyProductEndpoints(source: URL) {
  const match = source.pathname.match(/^(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?)(?:collections\/[^/]+\/)?products\/([^/]+)\/?$/i);
  if (!match || /\.(?:js|json)$/i.test(match[2])) return;
  const storefront = new URL(source);
  if (/^(?:www\.)?satechi\.net$/i.test(storefront.hostname)) storefront.hostname = 'satechi.com';
  const product = new URL(`${match[1]}products/${match[2]}.js`, storefront);
  const currency = new URL(`${match[1]}cart.js`, storefront);
  // Shopify can localize by server IP. Pin the public storefront country so the
  // product and cart endpoints agree with the regional URL chosen by the user.
  const country = storefrontCountry(source);
  if (country) { product.searchParams.set('country', country.code); currency.searchParams.set('country', country.code); }
  return {product, currency, handle: match[2]};
}

type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
const label = (value: unknown) => typeof value === 'string' ? value.replace(/<[^>]*>/g, '').trim().slice(0, 140) : '';
const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value / 100 : undefined;

/** ShopSimon publishes the same product JSON in its ordinary HTML when Ajax is unavailable. */
export function extractShopifyHtml(html: string, sourceUrl: string): Extracted | undefined {
  if (new URL(sourceUrl).hostname !== 'shop.simon.com') return undefined;
  const product = publicJsonAssignment(html, 'window.productObject');
  const currency = object(publicJsonAssignment(html, 'Shopify.currency')).active;
  if (!product || !/^[A-Z]{3}$/.test(typeof currency === 'string' ? currency : '')) return undefined;
  try {
    return {...extractShopify(product, {currency}, sourceUrl), method: 'Shopify public product JSON'};
  } catch { return undefined; }
}

export type ShopifyExtractOptions = {
  /** A supported store outside shopifyStoreRoots whose page showed Shopify markers (lib/importer/fetch.ts). */
  anyStore?: boolean;
  siteName?: string;
  shopHandle?: string;
};

export function extractShopify(data: unknown, currencyData: unknown, sourceUrl: string, context: ShopifyExtractOptions = {}): Extracted {
  const source = new URL(sourceUrl), endpoints = context.anyStore ? shopifyProductEndpoints(source) : shopifyEndpoints(source), product = object(data);
  if (!endpoints || product.handle !== endpoints.handle || !label(product.title) || !Array.isArray(product.variants)) throw Error('Не удалось определить товар магазина.');
  const currency = label(object(currencyData).currency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw Error('Магазин не подтвердил валюту цены.');
  const gallery = (values: unknown[]) => [...new Set(values.map(value => safeImage(typeof value === 'object' ? object(value).src : value, sourceUrl)).filter((value): value is string => Boolean(value)))].slice(0, 12);
  const images = gallery([product.featured_image, ...[product.images].flat()]);
  const options = Array.isArray(product.options) ? product.options.map(option => label(typeof option === 'string' ? option : object(option).name)) : [];
  const colorIndex = options.findIndex(name => /^(colou?r|shade|цвет)$/i.test(name));
  const choiceIndexes = options.map((_, index) => index).filter(index => index !== colorIndex);
  const variants: ProductVariant[] = product.variants.slice(0, 250).map(raw => {
    const v = object(raw), values = [v.option1, v.option2, v.option3].map(label);
    const variantPrice = amount(v.price), compareAt = amount(v.compare_at_price);
    const chosenIndexes = choiceIndexes.filter(index => values[index] && !/^default title$/i.test(values[index]));
    const optionValues=options.map((name,index)=>({name,value:values[index]??''})).filter(option=>option.value&&!/^default title$/i.test(option.value));
    const variantImages=gallery([v.featured_image]);
    return {sourceUrl:safeVariantSourceUrl(v.url,sourceUrl),productId:product.id===undefined?undefined:String(product.id),options:optionValues,images:variantImages,
      id: v.id === undefined ? undefined : String(v.id), label: label(v.public_title ?? v.title) || 'Стандартный', available: v.available === true,
      availabilityKnown: typeof v.available === 'boolean',
      price: variantPrice, ...(compareAt !== undefined && variantPrice !== undefined && compareAt > variantPrice ? { compareAtPrice: compareAt } : {}),
      image: variantImages[0] ?? (colorIndex<0?images[0]:undefined),
      size: chosenIndexes.map(index => values[index]).join(' / ') || undefined,
      sizeLabel: chosenIndexes.map(index => options[index]).join(' / ') || undefined,
      color: values[colorIndex] || undefined};
  });
  const requestedVariants = source.searchParams.getAll('variant');
  const selectedId = requestedVariants.length === 1 ? requestedVariants[0] : undefined;
  const matching = selectedId ? variants.filter(v => v.id === selectedId) : [];
  const selected = matching.length === 1 ? matching[0] : undefined;
  const missingRequestedVariant = requestedVariants.length > 0 && !selected;
  // A range/minimum never becomes the quoted price of an unselected variant.
  const prices = [...new Set(variants.map(v => v.price).filter(v => v !== undefined))];
  const price = missingRequestedVariant ? undefined : selected ? selected.price : prices.length === 1 ? prices[0] : undefined;
  // The "before" price follows the same rule: the selected option's, or one shared by every option at that price.
  const compares = [...new Set(variants.filter(v => v.price === price).map(v => v.compareAtPrice))];
  const referencePrice = price === undefined ? undefined : selected ? selected.compareAtPrice : compares.length === 1 ? compares[0] : undefined;
  const title = label(product.title), vendor = label(product.vendor);
  // The vendor can be the store's internal handle (Anker: "beta-anker-us"): the store's own name instead.
  const brand = vendor ? readableBrand(vendor, sourceUrl, {siteName: context.siteName, shopHandle: context.shopHandle}) : '';
  const category = categoryByStore[storeRoot(source.hostname)] ?? inferProductCategory(`${title} ${label(product.type)}`, brand);
  const warnings = ['Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.', 'Вес с упаковкой нужно проверить.'];
  if (price === undefined) warnings.push('Выберите вариант, чтобы получить его точную цену.');
  if (selected && !selected.available) warnings.push('Вариант из ссылки отсутствует в наличии. Выберите другой вариант.');
  if (missingRequestedVariant) warnings.push('Вариант из ссылки не найден или неоднозначен. Проверьте размер или цвет.');
  if (!variants.some(v => v.available)) warnings.push('Магазин не указал доступных вариантов этого товара.');
  return {variantScope:'group', groupId:product.id===undefined?undefined:String(product.id), variantsComplete:product.variants.length<=250, selectedVariantId:selected?.id, title, brand, category, declarationDescription: declarationFor(category, title, brand), image: selected?.image ?? images[0], images: gallery([selected?.image, ...images]), price, ...(referencePrice !== undefined ? { referencePrice } : {}), currency, variants: missingRequestedVariant ? variants.map(v => ({...v,price:undefined,compareAtPrice:undefined})) : variants, warnings, sourceUrl, method: 'Shopify product API', country: storefrontCountry(source)?.name};
}

/** A storefront page served by Shopify (its CDN or the Shopify.shop global), whatever the store's domain. */
export const isShopifyStorefrontPage = (html: string) => /cdn\.shopify\.com|\bShopify\.shop\s*=/.test(html);

/** The currency the page's Shopify storefront prices in (`Shopify.currency.active`), or undefined. */
export function shopifyPageCurrency(html: string) {
  const active = object(publicJsonAssignment(html, 'Shopify.currency')).active;
  return typeof active === 'string' && /^[A-Z]{3}$/.test(active) ? active : undefined;
}
