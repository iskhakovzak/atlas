import { extractMacysProduct } from './macys.ts';
import { extractSephoraProduct } from './sephora.ts';
import { extractWalmartProduct } from './walmart.ts';
import { extractCharlotteTilburyProduct } from './charlottetilbury.ts';
import { extractMangoProduct } from './mango.ts';
import { extractGapIncProduct } from './gapinc.ts';
import { extractUltaProduct } from './ulta.ts';
import { priorityMerchantProfiles } from './merchant-profiles.ts';
import { isEbayStoreHost } from './stores.ts';
import { inferNikeFootwearSizeSystem } from '../market/nike-size-chart.ts';
import { publicJsonStates } from './public-state.ts';
import { storefrontRegion } from './storefront-region.ts';
import { casioUkWatchModel, ProductPageRequiredError, sameNorthFaceArticle, sourceProductIds } from './source-identity.ts';
import { enrichMerchantOptions } from './merchant-options.ts';
import { extractShopifyHtml } from './shopify.ts';
import { safeVariantSourceUrl } from './variant-normalization.ts';
import { extractZalandoProduct } from './zalando.ts';
import { readableBrand, shopifyShopHandle } from './brand-name.ts';
export type ProductVariant = {
  id?: string;
  sourceUrl?: string;
  productId?: string;
  sellerId?: string;
  offerId?: string;
  colorId?: string;
  options?: {name:string;value:string}[];
  images?: string[];
  size?: string;
  sizeLabel?: string;
  sizeAlternates?: {system:string;value:string}[];
  color?: string;
  label: string;
  available: boolean;
  /** False means the merchant omitted a definitive stock signal. */
  availabilityKnown?: boolean;
  price?: number;
  /** The store's own "before the discount" price for this option (Shopify compare_at_price), only when above `price`. */
  compareAtPrice?: number;
  image?: string;
  /** Units left as the store itself reports them (eBay Browse API); never inferred from other signals. */
  quantity?: number;
  /** The store only says "more than N" (eBay hides exact stock above its threshold). */
  quantityMoreThan?: number;
};

export type ProductColorwayGallery = {
  colorId?: string;
  color: string;
  images: string[];
};

export type Extracted = {
  variantScope?: 'group'|'color'|'item';
  groupId?: string;
  variantsComplete?: boolean;
  /** Merchant identity from the selected structured product, never a guessed ID. */
  sku?: string;
  /** Exact option resolved from native URL controls; preview-only, not a stored SKU. */
  selectedVariantId?: string;
  title?: string;
  brand?: string;
  category?: ProductCategory;
  /** The store's own category trail, root first and joined with "|" (eBay categoryPath, page breadcrumbs). */
  categoryPath?: string;
  /** Item specifics as the store names them (eBay aspects, adidas attributes), bounded; read by the catalog filters. */
  aspects?: {name:string;value:string}[];
  declarationDescription?: string;
  image?: string;
  images?: string[];
  /** Optional, short-lived galleries for exact sibling colorways in a merchant product group. */
  colorwayImages?: ProductColorwayGallery[];
  /** Color belonging to the exact article selected by the source URL. */
  selectedVariantColor?: string;
  price?: number;
  /** The store's "before the discount" price for `price`, in `currency`; display only. */
  referencePrice?: number;
  currency?: string;
  variants?: ProductVariant[];
  shipping?: number;
  shippingCurrency?: string;
  shippingDestination?: string;
  boxedWeight?: number;
  weightKind?: "shipping" | "net";
  country?: string;
  warnings: string[];
  sourceUrl: string;
  /** Parsing metadata may be absent in an incomplete manual-entry fallback. */
  method?: string;
};

export type ProductCategory =
  | "Обувь"
  | "Одежда"
  | "Электроника"
  | "Аксессуары"
  | "Красота и уход"
  | "Дом и быт"
  | "Спорт"
  | "Другое";

type EmbeddedRecord = Record<string, unknown>;

/**
 * A number of priority merchants render their product page from a bounded
 * public JSON state blob instead of JSON-LD.  This parser is deliberately
 * conservative: it only accepts a state object that can be tied back to the
 * exact source path/id, and it never treats a recommendation as the product.
 * It is a fallback for public data, not a browser/CAPTCHA workaround.
 */
function embeddedJson(html: string) {
  return publicJsonStates(html);
}

function embeddedText(value: unknown) {
  return typeof value === "string" ? clean(value) : "";
}

function embeddedIdentifier(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return embeddedText(value);
}

function embeddedNumber(value: unknown) {
  if (value && typeof value === "object") {
    const record = value as EmbeddedRecord;
    return number(record.amount ?? record.value ?? record.current ?? record.price);
  }
  return number(value);
}

const embeddedObject = (value: unknown): EmbeddedRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as EmbeddedRecord : {};

/** Recognized public price shapes; ranges/minimums never become an exact price. */
function embeddedPrice(record: EmbeddedRecord) {
  const price = embeddedObject(record.price), info = embeddedObject(record.priceInfo);
  const sales = embeddedObject(price.sales), current = embeddedObject(info.currentPrice);
  return embeddedNumber(record.currentPrice ?? record.salePrice ?? record.finalPrice ?? sales.value ?? current.price ?? price.current_retail ?? record.price ?? record.amount);
}

function embeddedCurrency(record: EmbeddedRecord) {
  const price = embeddedObject(record.price), info = embeddedObject(record.priceInfo);
  const current = embeddedObject(info.currentPrice), sales = embeddedObject(price.sales);
  const currency = embeddedText(record.currency ?? record.currencyCode ?? record.priceCurrency ?? sales.currency ?? current.currencyUnit ?? price.currency ?? price.currency_code).toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : undefined;
}

function embeddedTitle(record: EmbeddedRecord) {
  const item = embeddedObject(record.item), description = embeddedObject(item.product_description);
  return embeddedText(record.name ?? record.title ?? record.productName ?? record.displayName ?? record.fullTitle ?? description.title);
}

function embeddedUrlMatches(value: unknown, sourceUrl: string) {
  if (sameNorthFaceArticle(value, sourceUrl)) return true;
  if (typeof value !== "string") return false;
  try {
    const candidate = new URL(value, sourceUrl), source = new URL(sourceUrl);
    if (candidate.protocol !== "https:" || candidate.username || candidate.password || candidate.port) return false;
    candidate.hostname = candidate.hostname.replace(/^www\./, "");
    source.hostname = source.hostname.replace(/^www\./, "");
    candidate.pathname = candidate.pathname.replace(/\/$/, "") || "/";
    source.pathname = source.pathname.replace(/\/$/, "") || "/";
    if (candidate.origin !== source.origin || candidate.pathname !== source.pathname) return false;
    // Tracking and a selected size do not identify a different listing.
    // A colour or another product-defining query value does.
    for (const url of [candidate, source]) {
      for (const key of [...url.searchParams.keys()]) {
        if (/^(utm_.+|gclid|fbclid|variant|size|sku)$/i.test(key)) url.searchParams.delete(key);
      }
      url.searchParams.sort();
    }
    return candidate.search === source.search;
  } catch { return false; }
}

function embeddedListingTokens(sourceUrl: string) {
  return sourceProductIds(sourceUrl);
}

function embeddedCandidateMatches(record: EmbeddedRecord, sourceUrl: string, tokens: Set<string>) {
  const urlFields = ['url', 'canonicalUrl', 'canonical', 'pdpUrl', 'productUrl', 'link', 'href', 'path'];
  const publishedUrls = urlFields.map(key => record[key]).filter(value => typeof value === 'string' && value.length > 0);
  if (publishedUrls.length) return publishedUrls.some(value => embeddedUrlMatches(value, sourceUrl));
  const idFields = ['itemId', 'productId', 'genericId', 'productCode', 'styleCode', 'articleNumber', 'tcin', 'sku', 'id'];
  return idFields.some(key => {
    const value = embeddedIdentifier(record[key]).toLowerCase();
    if (!value || value.length < 3) return false;
    // A numeric id must be long enough to be a real listing identifier. This
    // avoids matching a generic state key such as id=1 from a recommendation.
    if (/^\d+$/.test(value) && value.length < 5) return false;
    return tokens.has(value);
  });
}

function embeddedImages(record: EmbeddedRecord, sourceUrl: string) {
  const values: unknown[] = [];
  const imageInfo = embeddedObject(record.imageInfo), enrichment = embeddedObject(embeddedObject(record.item).enrichment);
  const targetImages = embeddedObject(enrichment.images);
  values.push(...(Array.isArray(imageInfo.allImages) ? imageInfo.allImages : []), imageInfo.thumbnailUrl,
    targetImages.primary_image_url, ...(Array.isArray(targetImages.alternate_image_urls) ? targetImages.alternate_image_urls : []));
  for (const key of ['image', 'images', 'gallery', 'media', 'pictures', 'photo', 'photos']) {
    const value = record[key];
    if (Array.isArray(value)) values.push(...value);
    else if (value !== undefined) values.push(value);
  }
  const urls = values.flatMap(value => {
    if (typeof value === 'string') return [value];
    if (!value || typeof value !== 'object') return [];
    const item = value as EmbeddedRecord;
    return [item.url, item.src, item.contentUrl, item.imageUrl, item.large, item.original];
  });
  return dedupeSafeImages(urls, sourceUrl);
}

function embeddedAvailability(record: EmbeddedRecord) {
  for (const key of ['available', 'isAvailable', 'inStock', 'availableForSale', 'orderable']) {
    if (typeof record[key] === 'boolean') return {available: record[key], availabilityKnown: true};
  }
  for (const key of ['quantity', 'stock', 'inventory', 'quantityAvailable']) {
    if (typeof record[key] === 'number') return {available: record[key] > 0, availabilityKnown: true};
    if (record[key] && typeof record[key] === 'object') {
      const amount = embeddedNumber(record[key]);
      if (amount !== undefined) return {available: amount > 0, availabilityKnown: true};
    }
  }
  const state = embeddedText(record.availability ?? record.availabilityStatus ?? record.stockStatus ?? record.status).toLowerCase();
  if (state) {
    if (/out.?of.?stock|sold.?out|unavailable|inactive|discontinued|not.?available/.test(state)) return {available: false, availabilityKnown: true};
    if (/^(?:https?:\/\/schema.org\/)?(?:in.?stock|available|active|buyable|orderable|in_stock)$/i.test(state)) return {available: true, availabilityKnown: true};
  }
  return {available: true, availabilityKnown: false};
}

function embeddedOptionEntries(record: EmbeddedRecord) {
  const entries: {name: string; value: string}[] = [];
  for (const key of ['optionValues', 'selectedOptions', 'additionalProperty', 'variationAttributes', 'variationValues', 'attributes', 'options']) {
    const raw = record[key];
    if (Array.isArray(raw)) {
      for (const value of raw) {
        if (!value || typeof value !== 'object') continue;
        const item = value as EmbeddedRecord;
        const name = embeddedText(item.name ?? item.label ?? item.propertyID ?? item.optionName ?? item.key);
        const rawValue = item.value ?? item.selectedValue ?? item.valueName ?? item.optionValue;
        const nested = rawValue && typeof rawValue === 'object' ? rawValue as EmbeddedRecord : undefined;
        const optionValue = embeddedText(nested?.name ?? nested?.label ?? nested?.value ?? rawValue);
        if (name && optionValue) entries.push({name, value: optionValue});
      }
    } else if (raw && typeof raw === 'object') {
      for (const [name, value] of Object.entries(raw as EmbeddedRecord)) {
        const nested = value && typeof value === 'object' ? value as EmbeddedRecord : undefined;
        const optionValue = embeddedText(nested?.value ?? nested?.label ?? nested?.name ?? value);
        if (name && optionValue) entries.push({name: clean(name), value: optionValue});
      }
    }
  }
  const seen = new Set<string>();
  return entries.filter(entry => {
    const key = `${entry.name.toLowerCase()}\u0000${entry.value.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function embeddedVariantAxes(record: EmbeddedRecord) {
  const options = embeddedOptionEntries(record);
  const option = (pattern: RegExp) => options.find(item => pattern.test(item.name));
  const color = embeddedText(record.color ?? record.colour ?? record.colorName ?? record.colourName ?? record.shade ?? record.shadeName ?? record.tone)
    || option(/color|colour|shade|tone|couleur|farbe|tono/i)?.value
    || '';
  const band = embeddedText(record.band ?? record.bandSize) || option(/^(?:band|band size|banda)$/i)?.value || '';
  const cup = embeddedText(record.cup ?? record.cupSize) || option(/^(?:cup|cup size|copa)$/i)?.value || '';
  const sizeEntry = option(/size|dimension|talla|tamaño|talle|taille|größe|groesse|format|volume/i);
  // schema.org's SizeSpecification is an object with the size in its name (ECCO: {"@type":"SizeSpecification","name":"39"}).
  const sizeSpec = record.size && typeof record.size === 'object' && !Array.isArray(record.size) ? embeddedObject(record.size).name : record.size;
  const size = embeddedText(sizeSpec ?? record.sizeName ?? record.dimension ?? record.format ?? record.volume)
    || (band && cup ? `${band} ${cup}` : band || cup || sizeEntry?.value || '');
  const sourceSizeLabel = embeddedText(record.sizeLabel ?? record.sizeType ?? sizeEntry?.name);
  const sizeLabel = band && cup ? 'Band / cup' : sourceSizeLabel || (size ? 'Размер' : undefined);
  return {color, size, sizeLabel};
}

function embeddedOptionLabel(record: EmbeddedRecord) {
  const direct = embeddedText(record.label ?? record.title ?? record.name ?? record.displayName);
  const optionValues = record.optionValues ?? record.options ?? record.selectedOptions;
  const values = Array.isArray(optionValues)
    ? optionValues.flatMap(value => {
      if (typeof value === 'string') return [clean(value)];
      if (value && typeof value === 'object') {
        const item = value as EmbeddedRecord;
        return [embeddedText(item.value ?? item.label ?? item.name)];
      }
      return [];
    }).filter(Boolean)
    : [];
  const namedValues = embeddedOptionEntries(record).map(item => item.value);
  return direct || [...new Set([...values, ...namedValues])].join(' · ');
}

function embeddedVariants(record: EmbeddedRecord, sourceUrl: string): ProductVariant[] {
  const raw = ['variants', 'skus', 'children', 'offers', 'items', 'sizes'].flatMap(key => Array.isArray(record[key]) ? record[key] : []);
  const variants = raw.flatMap(value => {
    if (!value || typeof value !== 'object') return [];
    const item = value as EmbeddedRecord;
    // Never attach an option's amount in another currency to the parent quote.
    if (embeddedCurrency(item) && embeddedCurrency(record) && embeddedCurrency(item) !== embeddedCurrency(record)) return [];
    const axes = embeddedVariantAxes(item);
    const label = embeddedOptionLabel(item);
    const color = axes.color;
    const size = axes.size;
    const variantLabel = [color, size].filter(Boolean).join(' · ') || label;
    if (!variantLabel) return [];
    const availability = embeddedAvailability(item);
    const id = embeddedIdentifier(item.sku ?? item.skuId ?? item.variantId ?? item.id ?? item.gtin ?? item.ean) || undefined;
    const image = embeddedImages(item, sourceUrl)[0];
    return [{
      id,
      sourceUrl: safeVariantSourceUrl(item.url ?? item.productUrl ?? item.pdpUrl,sourceUrl),
      productId: embeddedIdentifier(item.productId) || undefined,
      sellerId: embeddedIdentifier(item.sellerId) || undefined,
      offerId: embeddedIdentifier(item.offerId) || undefined,
      colorId: embeddedIdentifier(item.colorId ?? item.colourId) || undefined,
      options: embeddedOptionEntries(item),
      images: embeddedImages(item,sourceUrl),
      label: variantLabel.slice(0, 120),
      color: color || undefined,
      size: size || undefined,
      sizeLabel: axes.sizeLabel,
      price: embeddedPrice(item),
      image,
      ...availability,
    } satisfies ProductVariant];
  }).slice(0, 80);
  const counts = new Map<string, number>();
  const identity=(item:ProductVariant)=>[item.id,item.productId,item.sellerId,item.offerId].join('\u0000');
  for (const item of variants) if (item.id) counts.set(identity(item), (counts.get(identity(item)) ?? 0) + 1);
  for (const item of variants) if (item.id && counts.get(identity(item))! > 1) delete item.id;
  return variants;
}

function embeddedCandidateRecords(root: unknown, sourceUrl: string) {
  const tokens = embeddedListingTokens(sourceUrl), candidates: EmbeddedRecord[] = [];
  const visited = new WeakSet<object>();
  let visitedCount = 0;
  const visit = (value: unknown, depth = 0) => {
    if (depth > 14 || visitedCount >= 4000 || !value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);
    visitedCount++;
    if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
    const record = value as EmbeddedRecord;
    if (embeddedCandidateMatches(record, sourceUrl, tokens)) {
      const title = embeddedTitle(record);
      const price = embeddedPrice(record);
      const variants = embeddedVariants(record, sourceUrl);
      if (title && (price !== undefined || variants.some(item => item.price !== undefined))) candidates.push(record);
    }
    for (const child of Object.values(record)) visit(child, depth + 1);
  };
  visit(root);
  return candidates;
}

/** The one currency the page's JSON-LD offers and price meta tags name, or undefined when they name none or several. */
export function pageStructuredCurrency(html: string): string | undefined {
  const found = new Set<string>();
  for (const match of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi))
    for (const value of match[1].matchAll(/"priceCurrency"\s*:\s*"([A-Za-z]{3})"/g)) found.add(value[1].toUpperCase());
  for (const value of html.matchAll(/<meta\b[^>]*(?:product|og):price:currency["'][^>]*content\s*=\s*["']([A-Za-z]{3})["']/gi)) found.add(value[1].toUpperCase());
  return found.size === 1 ? [...found][0] : undefined;
}

function extractPriorityEmbedded(html: string, sourceUrl: string): Extracted | undefined {
  const source = new URL(sourceUrl);
  const priorityRoots = new Set(priorityMerchantProfiles.map(profile => profile.root));
  const hostname = source.hostname.toLowerCase().replace(/^www2?\./, '');
  const ebayRoot = isEbayStoreHost(hostname) ? hostname : undefined;
  const root = priorityRoots.has(hostname)
    ? hostname
    : [...priorityRoots].filter(value => hostname.endsWith(`.${value}`)).sort((a, b) => b.length - a.length)[0] ?? ebayRoot;
  if (!root) return;
  const candidate = embeddedJson(html).flatMap(value => embeddedCandidateRecords(value, sourceUrl))[0];
  if (!candidate) return;
  const variants = embeddedVariants(candidate, sourceUrl);
  const selectedId = new URL(sourceUrl).searchParams.get('variant') ?? new URL(sourceUrl).searchParams.get('skuId');
  const selected = selectedId ? variants.find(item => item.id === selectedId) : undefined;
  const price = selected ? selected.price ?? embeddedPrice(candidate) : embeddedPrice(candidate);
  const title = embeddedTitle(candidate).slice(0, 140) || undefined;
  const rawBrand = candidate.brand;
  const brand = (typeof rawBrand === 'object' && rawBrand ? embeddedText((rawBrand as EmbeddedRecord).name ?? (rawBrand as EmbeddedRecord).label) : embeddedText(rawBrand)) || undefined;
  // Tommy Hilfiger's European stores leave the currency out of the state blob; the page's own structured data names it.
  const currency = embeddedCurrency(candidate) ?? pageStructuredCurrency(html);
  const images = dedupeSafeImages([selected?.image, ...embeddedImages(candidate, sourceUrl)], sourceUrl);
  const image = images[0];
  const category = inferProductCategory([title, embeddedText(candidate.category), embeddedText(candidate.productType), embeddedText(candidate.description)].filter(Boolean).join(' '), brand ?? '');
  const availability = embeddedAvailability(candidate);
  const baseVariant = variants.length ? variants : title ? [{label: 'Выбранный вариант', price, image, ...availability} satisfies ProductVariant] : [];
  if (!title && price === undefined && !images.length) return;
  const weight = parseWeight(candidate.shippingWeight ?? candidate.boxedWeight ?? candidate.weight);
  const shipping = embeddedNumber(candidate.shipping ?? candidate.shippingPrice ?? candidate.deliveryPrice);
  const warnings = ['Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.'];
  if (variants.length) warnings.push('Варианты получены из публичных данных магазина.');
  if (!variants.length) warnings.push('Магазин не отдал матрицу вариантов: выберите товар вручную, если он требует размера или цвета.');
  return {
    sku: embeddedText(candidate.sku ?? candidate.productId ?? candidate.itemId ?? candidate.styleCode) || undefined,
    title,
    brand,
    category,
    declarationDescription: declarationFor(category, title ?? '', brand),
    image,
    images,
    selectedVariantColor: selected?.color,
    price,
    currency,
    variants: baseVariant,
    shipping,
    shippingCurrency: currency,
    boxedWeight: weight,
    weightKind: weight ? 'shipping' : undefined,
    country: inferStorefrontCountry(sourceUrl, currency),
    warnings,
    sourceUrl,
    method: `${root} embedded product data`,
  };
}

/** ASOS publishes the product's size map and its public stock/price snapshot
 * separately in the product page. Join them only by the exact product and
 * variant IDs; a product-level in-stock flag is not enough to enable sizes. */
export function extractAsosProduct(html: string, sourceUrl: string, fallback: Extracted): Extracted | undefined {
  const source = new URL(sourceUrl);
  if (!/(^|\.)asos\.com$/i.test(source.hostname)) return;
  const requestedId = source.pathname.match(/\/prd\/(\d+)(?:\/|$)/i)?.[1];
  if (!requestedId) return;

  const marker = 'window.asos.pdp.config.product = ';
  let offset = html.lastIndexOf(marker), product: EmbeddedRecord | undefined;
  while (offset >= 0) {
    const start = offset + marker.length;
    const end = html.indexOf(';', start);
    if (end > start && end - start <= 500_000) {
      try {
        const candidate = JSON.parse(html.slice(start, end)) as EmbeddedRecord;
        if (String(candidate.id ?? '') === requestedId) { product = candidate; break; }
      } catch {}
    }
    offset = html.lastIndexOf(marker, offset - 1);
  }
  if (!product || !Array.isArray(product.variants)) return;

  const stockMarker = 'window.asos.pdp.config.stockPriceResponse = ';
  const stockStart = html.indexOf(stockMarker);
  let stockProduct: EmbeddedRecord | undefined;
  if (stockStart >= 0) {
    const start = stockStart + stockMarker.length;
    const end = html.indexOf(';', start);
    if (end > start && end - start <= 250_000) {
      try {
        const literal = html.slice(start, end).trim();
        const json = literal.startsWith("'") && literal.endsWith("'")
          ? literal.slice(1, -1).replaceAll(String.fromCharCode(92, 34), '"')
          : '';
        const records = JSON.parse(json) as EmbeddedRecord[];
        stockProduct = Array.isArray(records) ? records.find(record => String(record.productId ?? '') === requestedId) : undefined;
      } catch {}
    }
  }

  const stockById = new Map<string, EmbeddedRecord>();
  if (Array.isArray(stockProduct?.variants)) {
    for (const item of stockProduct.variants) {
      if (item && typeof item === 'object' && item.id !== undefined) stockById.set(String(item.id), item as EmbeddedRecord);
    }
  }
  const variants = product.variants.flatMap(value => {
    if (!value || typeof value !== 'object') return [];
    const item = value as EmbeddedRecord;
    const rawId = item.variantId ?? item.id;
    const id = embeddedText(typeof rawId === 'number' ? String(rawId) : rawId);
    const size = embeddedText(item.size ?? item.brandSize);
    if (!id || !size) return [];
    const stock = stockById.get(id);
    const stockSignal = typeof stock?.isInStock === 'boolean' ? stock.isInStock : undefined;
    const productSignal = typeof item.isAvailable === 'boolean' ? item.isAvailable : undefined;
    const known = stockSignal !== undefined || productSignal !== undefined;
    const available = stockSignal ?? productSignal ?? true;
    const stockPrice = stock?.price && typeof stock.price === 'object' ? stock.price as EmbeddedRecord : undefined;
    const currentPrice = stockPrice?.current && typeof stockPrice.current === 'object' ? (stockPrice.current as EmbeddedRecord).value : undefined;
    return [{
      id,
      size,
      sizeLabel: 'Размер',
      color: embeddedText(item.colour ?? item.color) || undefined,
      label: [embeddedText(item.colour ?? item.color), size].filter(Boolean).join(' · '),
      available,
      availabilityKnown: known,
      price: embeddedNumber(currentPrice),
      image: fallback.image,
    } satisfies ProductVariant];
  }).slice(0, 80);
  if (!variants.length) return;

  const current = stockProduct?.productPrice && typeof stockProduct.productPrice === 'object'
    ? (stockProduct.productPrice as EmbeddedRecord).current
    : undefined;
  const currentRecord = current && typeof current === 'object' ? current as EmbeddedRecord : undefined;
  const category = inferProductCategory([embeddedText(product.name), embeddedText((product.productType as EmbeddedRecord | undefined)?.name)].filter(Boolean).join(' '), embeddedText(product.brandName));
  const warnings = [...fallback.warnings.filter(warning => !/Цена не найдена|подтверждённый статус наличия/i.test(warning))];
  warnings.push('Размеры и цена загружены из публичных данных ASOS.');
  return {
    ...fallback,
    sku: embeddedText(product.productCode) || fallback.sku,
    title: embeddedText(product.name).slice(0, 140) || fallback.title,
    brand: embeddedText(product.brandName) || fallback.brand,
    category,
    declarationDescription: declarationFor(category, embeddedText(product.name) || fallback.title || '', embeddedText(product.brandName) || fallback.brand),
    price: embeddedNumber(currentRecord?.value) ?? fallback.price,
    currency: embeddedText((stockProduct?.productPrice as EmbeddedRecord | undefined)?.currency).toUpperCase() || fallback.currency,
    variants,
    country: inferStorefrontCountry(sourceUrl, embeddedText((stockProduct?.productPrice as EmbeddedRecord | undefined)?.currency) || fallback.currency),
    warnings,
    method: 'ASOS product and stock data',
  };
}

const clean = (s: unknown) =>
  typeof s === "string"
    ? s
        .replace(/<[^>]*>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, (_, n) =>
          String.fromCodePoint(Math.min(Number(n), 0x10ffff)),
        )
        .trim()
    : "";

const number = (v: unknown) => {
  if (typeof v === "number")
    return Number.isFinite(v) && v >= 0 ? v : undefined;
  if (typeof v !== "string") return undefined;
  // "$129.99", "129,99 \u20ac", "USD 129.99", "US$ 5", "1'299.00": the currency mark and Swiss apostrophes go first.
  const spaced = v.trim().replace(/[\s\u00a0\u202f]/g, '');
  let text = spaced
    .replace(/^[A-Z]{3}(?=\d)/, '').replace(/(?<=\d)[A-Z]{3}$/, '')
    .replace(/^[A-Z]{0,2}\p{Sc}/u, '').replace(/\p{Sc}$/u, '')
    .replace(/(?<=\d)['\u2019](?=\d{3}(?:\D|$))/g, '');
  if (!text || !/^\d[\d.,]*$/.test(text)) return undefined;
  // Display text ("€1.299", "$1.299.990" in pesos) groups thousands with dots; a bare schema value ("1.299") stays.
  if (text !== spaced && /^\d{1,3}(?:\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (text.includes(',')) text = /^\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * JSON-LD as stores ship it: wrapped in <!-- --> or CDATA, or with raw line breaks inside strings (invalid JSON that
 * search engines tolerate). The plain parse runs first; the cleanup only when it fails.
 */
function structuredJson(text: string): unknown {
  try { return JSON.parse(text); } catch { /* cleaned below */ }
  const cleaned = text.trim()
    .replace(/^(?:\/\*\s*|\/\/\s*)?<!\[CDATA\[(?:\s*\*\/)?/, '').replace(/(?:\/\*\s*|\/\/\s*)?\]\]>(?:\s*\*\/)?$/, '').trim()
    .replace(/^(?:\/\/\s*)?<!--/, '').replace(/(?:\/\/\s*)?-->$/, '')
    .replace(/[\r\n\t]+/g, ' ').trim();
  try { return JSON.parse(cleaned); } catch { return undefined; }
}

/**
 * The selling price of an offer: `price`, else its priceSpecification — when that is a list, the entry that is not
 * the list/strikethrough ("was") price.
 */
function offerQuote(offer: unknown): {price?: unknown; currency?: unknown} {
  if (!offer || typeof offer !== 'object') return {};
  const record = offer as Record<string, unknown>;
  const specs = [record.priceSpecification].flat().filter((spec): spec is Record<string, unknown> => Boolean(spec) && typeof spec === 'object' && !Array.isArray(spec));
  // A unit price ("€9.98 per 100 ml": a referenceQuantity other than one plain unit) is never the item's price.
  const unitPrice = (spec: Record<string, unknown>) => {
    const quantity = spec.referenceQuantity as Record<string, unknown> | undefined | null;
    return quantity !== undefined && quantity !== null && !(typeof quantity === 'object' && Number(quantity.value) === 1 && !quantity.unitCode);
  };
  const selling = specs.find(spec => !unitPrice(spec) && !/(?:ListPrice|StrikethroughPrice|MSRP|SRP)$/i.test(clean(spec.priceType)))
    ?? (specs.length === 1 && !unitPrice(specs[0]) ? specs[0] : undefined);
  return {price: record.price ?? selling?.price, currency: record.priceCurrency ?? selling?.priceCurrency};
}

/** The `content` of the first element carrying itemprop=<name> (a <span> or <link>, not only <meta>). */
function microdataContent(html: string, name: string) {
  const tag = html.match(new RegExp(String.raw`<[a-z]+\b[^<>]*\bitemprop\s*=\s*["']?${name}["']?(?=[\s/>])[^<>]*>`, 'i'))?.[0];
  const value = tag?.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
  return value ? clean(value[1] ?? value[2] ?? value[3]) || undefined : undefined;
}

export function safeImage(value: unknown, base: string) {
  const s =
    typeof value === "string"
      ? value
      : typeof value === "object" && value
        ? String(
            (value as Record<string, unknown>).url ??
              (value as Record<string, unknown>).contentUrl ??
              "",
          )
        : "";
  try {
    const u = new URL(s, base);
    if (
      !s ||
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      !u.hostname.includes(".") ||
      /^[\d.:\[\]]+$/.test(u.hostname) ||
      u.hostname.endsWith(".local") ||
      u.hostname === "localhost"
    )
      return undefined;
    return u.href;
  } catch {
    return undefined;
  }
}

/** Keep one representative for rendition URLs that point to the same source photo. */
export function dedupeSafeImages(values: unknown[], base: string, limit = 12) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const safe = safeImage(value, base);
    if (!safe) continue;
    try {
      const url = new URL(safe);
      url.hash = '';
      const host = url.hostname.toLowerCase();
      const amazonImages = host === 'm.media-amazon.com' || host.endsWith('.media-amazon.com') || host === 'images-na.ssl-images-amazon.com' || host === 'images-eu.ssl-images-amazon.com';
      const ebayImages = host === 'i.ebayimg.com';
      if (amazonImages) url.pathname = url.pathname.replace(/\._(?:AC|UX|SX|SL|SY|UL|SS|SR|CR|FM)(?:_[A-Z]{2}\d{2,4}(?:,\d{2,4})?)+(?:_[A-Z]{2}\d{1,3})*_?(?=\.[^./]+$)/i, '');
      if (ebayImages) url.pathname = url.pathname.replace(/\/s-l\d{2,4}(?=\.(?:jpe?g|png|webp)$)/i, '/s-lSIZE');
      // Most storefronts expose the same source photo through several CDN
      // sizes. These parameters only affect rendition, not the selected
      // product/color; remove them across hosts while preserving identity
      // parameters such as `variant`, `color` and version/cache keys.
      const renditionParams = new Set(['w', 'h', 'width', 'height', 'wid', 'hei', 'sw', 'sh', 'qlt', 'quality', 'fmt', 'format', 'fit', 'crop', 'resize', 'auto', 'sm']);
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:utm_.+|gclid|fbclid|dclid|msclkid|igshid)$/i.test(key) || renditionParams.has(key.toLowerCase())) url.searchParams.delete(key);
      }
      // Shopify encodes image size in the filename (`photo_300x.jpg`,
      // `photo_1200x1200.jpg`). Keep the original first URL for display, but
      // compare those variants by their shared source filename.
      if (host === 'cdn.shopify.com') {
        url.pathname = url.pathname.replace(/_(?:\d{1,5}x\d{0,5}|x\d{1,5})(?=\.[^./]+$)/i, '');
      }
      url.searchParams.sort();
      const key = url.href;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(safe);
      if (result.length >= limit) break;
    } catch {
      // safeImage already validated the URL; malformed values are ignored defensively.
    }
  }
  return result;
}

export function parseWeight(value: unknown) {
  if (!value || typeof value !== "object") return undefined;
  const q = value as Record<string, unknown>;
  const n = number(q.value);
  if (n === undefined || n <= 0) return undefined;
  const unit = String(q.unitCode ?? q.unitText ?? "").toLowerCase();
  const factor = (
    {
      kg: 1,
      kilogram: 1,
      kilograms: 1,
      kgm: 1,
      g: 0.001,
      gram: 0.001,
      grams: 0.001,
      grm: 0.001,
      lb: 0.45359237,
      lbs: 0.45359237,
      lbr: 0.45359237,
      oz: 0.0283495231,
      onz: 0.0283495231,
    } as Record<string, number>
  )[unit];
  if (!factor) return undefined;
  const kilograms = Math.ceil(n * factor * 1000) / 1000;
  return kilograms > 0 && kilograms <= 49.5 ? kilograms : undefined;
}

const regionNames: Record<string, string> = {
  US: "США",
  ES: "Испания",
  DE: "Германия",
  GB: "Великобритания",
  FR: "Франция",
  IT: "Италия",
  RO: "Румыния",
  CN: "Китай",
  TR: "Турция",
  JP: "Япония",
  KR: "Южная Корея",
  AE: "ОАЭ",
  CA: "Канада",
  AU: "Австралия",
};

export function inferProductCategory(
  title: string,
  brand = "",
): ProductCategory {
  const text = (title + " " + brand).toLowerCase();
  if (
    /sneaker|shoe|boot|sandal|trainer|кроссов|обув|туфл|ботин|zapato|zapatilla/.test(
      text,
    )
  )
    return "Обувь";
  if (
    /phone|headphone|earbuds|laptop|tablet|camera|console|monitor|charger|adapter|power bank|keyboard|mouse|cable|hub|airtag|smart\s*tag|bluetooth\s*tracker|item\s*tracker|телефон|наушник|ноутбук|планшет|камера|приставк|заряд|адаптер|клавиатур|мышь|трекер|метк/.test(
      text,
    )
  )
    return "Электроника";
  if (
    /beauty|lipstick|lip gloss|lip oil|lip balm|blush|concealer|foundation|mascara|serum|cream|cleanser|moisturizer|perfume|makeup|skincare|крем|сыворот|духи|помад|космет|румян|тушь|бальзам/.test(
      text,
    )
  )
    return "Красота и уход";
  if (
    /bag|backpack|wallet|belt|watch|jewelry|рюкзак|сумк|кошел|ремень|час|украшен/.test(
      text,
    )
  )
    return "Аксессуары";
  if (
    /tent|dumbbell|yoga|running|football|ski|sport|палатк|гантел|йог|бег|спорт|лыж/.test(
      text,
    )
  )
    return "Спорт";
  if (
    /chair|table|lamp|kitchen|bedding|furniture|стул|стол|ламп|кухн|постель|мебел/.test(
      text,
    )
  )
    return "Дом и быт";
  if (
    /clothing|apparel|jersey|shirt|dress|jacket|coat|jeans|pants|hoodie|t-shirt|skirt|legging|bra|bralette|underwear|shorts|sweater|cardigan|blazer|jumpsuit|tracksuit|футбол|куртк|пальто|джинс|брюк|плать|юбк|легинс|белье|vestido|sujetador|lencer[ií]a|ropa\s+interior|bragas|bañador|pijama/.test(
      text,
    )
  )
    return "Одежда";
  return "Другое";
}

/**
 * Category from a JSON-LD BreadcrumbList: the deepest crumb that names a known department wins.
 * A crumb listing several departments ("Shoes & Accessories") is ambiguous and skipped.
 */
export function breadcrumbCategory(nodes: readonly Record<string, unknown>[]): ProductCategory | undefined {
  const list = nodes.find(node => [node['@type']].flat().includes('BreadcrumbList') && Array.isArray(node.itemListElement));
  if (!list) return;
  const crumbs = (list.itemListElement as unknown[])
    .flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const entry = item as Record<string, unknown>, nested = entry.item && typeof entry.item === 'object' ? entry.item as Record<string, unknown> : undefined;
      const name = clean(entry.name ?? nested?.name).slice(0, 120);
      return name ? [{name, position: Number(entry.position) || 0}] : [];
    })
    .sort((a, b) => a.position - b.position)
    .slice(0, 12);
  for (const crumb of crumbs.reverse()) {
    if (/,|&| and | y | et /i.test(crumb.name) && new Set(crumb.name.split(/,|&| and | y | et /i).map(part => inferProductCategory(part)).filter(value => value !== 'Другое')).size > 1) continue;
    const category = inferProductCategory(crumb.name);
    if (category !== 'Другое') return category;
  }
}

/** The crumb names of a JSON-LD BreadcrumbList, root first, joined with "|". */
export function breadcrumbPath(nodes: readonly Record<string, unknown>[]): string | undefined {
  const list = nodes.find(node => [node['@type']].flat().includes('BreadcrumbList') && Array.isArray(node.itemListElement));
  if (!list) return;
  const names = (list.itemListElement as unknown[]).flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const entry = item as Record<string, unknown>, nested = entry.item && typeof entry.item === 'object' ? entry.item as Record<string, unknown> : undefined;
    const name = clean(entry.name ?? nested?.name).replace(/\|/g, '/').slice(0, 80);
    return name ? [{name, position: Number(entry.position) || 0}] : [];
  }).sort((a, b) => a.position - b.position).slice(0, 8).map(crumb => crumb.name);
  return names.length ? names.join('|').slice(0, 300) : undefined;
}

export const maxExtractedAspects = 40;
/** Item specifics without blanks or repeated names, short enough to keep with a card. */
export function boundedAspects(pairs: readonly {name?: unknown; value?: unknown}[]): {name: string; value: string}[] | undefined {
  const seen = new Set<string>(), out: {name: string; value: string}[] = [];
  for (const pair of pairs) {
    const raw = Array.isArray(pair?.value) ? pair.value.filter(v => typeof v === 'string').join(', ') : pair?.value;
    const name = clean(pair?.name).slice(0, 80), value = clean(raw).slice(0, 140);
    if (!name || !value || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase()); out.push({name, value});
    if (out.length >= maxExtractedAspects) break;
  }
  return out.length ? out : undefined;
}

const optionalFields = <T extends Record<string, unknown>>(fields: T) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<T>;
/** JSON-LD Product facts a filter can use: gender, material and the store's additionalProperty rows. */
function structuredAspects(p: Record<string, unknown> | undefined) {
  if (!p) return undefined;
  const audience = p.audience && typeof p.audience === 'object' ? p.audience as Record<string, unknown> : undefined;
  return boundedAspects([
    {name: 'Department', value: p.gender ?? audience?.suggestedGender},
    {name: 'Material', value: p.material},
    ...(Array.isArray(p.additionalProperty) ? p.additionalProperty.slice(0, 40).map(row => row && typeof row === 'object' ? row as Record<string, unknown> : {}) : []),
  ]);
}

export function declarationFor(
  category: ProductCategory,
  title: string,
  brand = "",
) {
  const item = {
    Обувь: "Обувь для личного пользования",
    Одежда: "Одежда для личного пользования",
    Электроника: "Электронное устройство для личного пользования",
    Аксессуары: "Аксессуар для личного пользования",
    "Красота и уход": "Косметика или средства ухода для личного пользования",
    "Дом и быт": "Товар для дома и личного пользования",
    Спорт: "Спортивный товар для личного пользования",
    Другое: "Товар для личного пользования",
  }[category];
  const cleanTitle = clean(title).slice(0, 100);
  return `${brand ? clean(brand) + " — " : ""}${cleanTitle || item}. ${item}.`;
}

function assignedJson(html: string, name: string) {
  const marker = `window.zara.${name}`;
  const markerAt = html.indexOf(marker);
  if (markerAt < 0) return undefined;
  const start = html.indexOf("{", markerAt + marker.length);
  if (start < 0) return undefined;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1)) as Record<string, unknown>;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

type ZaraSize = { id?: number|string; sku?: string; name?: string; availability?: string; price?: number };
type ZaraMedia = {
  url?: string;
  extraInfo?: { deliveryUrl?: string };
};
type ZaraColor = {
  name?: string;
  productId?: number;
  price?: number;
  sizes?: ZaraSize[];
  xmedia?: ZaraMedia[];
};

function extractAnker(html: string, sourceUrl: string): Extracted | undefined {
  const source = new URL(sourceUrl);
  if (!/(^|\.)anker\.com$/i.test(source.hostname)) return;
  const match = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return;
  try {
    const root = JSON.parse(match[1]) as {props?:{pageProps?:{product?:Record<string, unknown>}}};
    const product = root.props?.pageProps?.product;
    const handle = clean(product?.handle);
    if (!product || !handle || !source.pathname.toLowerCase().includes(`/products/${handle.toLowerCase()}`) || !Array.isArray(product.variants)) return;
    const variants: ProductVariant[] = product.variants.slice(0, 250).map(raw => {
      const value = raw as Record<string, unknown>, name = clean(value.name), parts = name.split(/\s*\|\s*/, 2);
      const image = value.image as Record<string, unknown> | undefined;
      return {
        id: clean(value.id).match(/(\d+)$/)?.[1],
        color: parts[0] || undefined,
        size: parts[1] || undefined,
        label: name || 'Стандартный',
        available: value.availableForSale === true && value.currentlyNotInStock !== true && value.quantityAvailable !== 0,
        availabilityKnown: typeof value.availableForSale === 'boolean' || value.quantityAvailable !== undefined || value.currentlyNotInStock !== undefined,
        price: number(value.price),
        image: safeImage(image?.url, sourceUrl),
      };
    }).filter(variant => variant.label);
    const selectedId = source.searchParams.get('variant');
    const selected = selectedId ? variants.find(variant => variant.id === selectedId) : undefined;
    const prices = [...new Set(variants.map(variant => variant.price).filter(value => value !== undefined))];
    const images = [...new Set([selected?.image, ...[product.images].flat().map(value => safeImage((value as Record<string, unknown>)?.url ?? value, sourceUrl))].filter((value): value is string => Boolean(value)))].slice(0, 12);
    const title = clean(product.title ?? product.name).slice(0, 140), brand = readableBrand(clean(product.vendor), sourceUrl, {fallback: 'Anker'});
    const warnings = ['Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.', 'Вес с упаковкой нужно проверить.'];
    if (!selected && prices.length !== 1) warnings.push('Выберите вариант, чтобы получить его точную цену.');
    return {title,brand,category:'Электроника',declarationDescription:declarationFor('Электроника',title,brand),image:selected?.image??images[0],images,price:selected?.price??(prices.length===1?prices[0]:undefined),currency:'USD',variants,warnings,sourceUrl,method:'Anker product data',country:'США'};
  } catch { return; }
}

/** The JSON object or array that starts at `start` (strings and escapes respected); undefined when it does not parse. */
function balancedJsonAt(text: string, start: number): unknown {
  const open = text[start];
  if (open !== '{' && open !== '[') return undefined;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < text.length && i - start < 3_000_000; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)); } catch { return undefined; }
    }
  }
  return undefined;
}

/** `"key" : {…}` or `"key" : […]` at or after `from`. */
function jsonAfterKey(text: string, key: string, from = 0): unknown {
  const pattern = new RegExp(`"${key}"\\s*:\\s*(?=[\\[{])`, 'g');
  pattern.lastIndex = from;
  const match = pattern.exec(text);
  return match ? balancedJsonAt(text, match.index + match[0].length) : undefined;
}

const amazonDimensionNames: Record<string, string> = {size_name: 'Size', color_name: 'Color', style_name: 'Style', pattern_name: 'Pattern', configuration_name: 'Configuration', item_package_quantity: 'Pack', material_type: 'Material', flavor_name: 'Flavor', scent_name: 'Scent'};

/**
 * Amazon's twister script lists every child ASIN of the listing with its dimension values (size, colour, style…)
 * and a gallery per colour. Only the open ASIN's price is on the page: the others are left without a price and carry
 * their own /dp/ link, which the order form loads when that option is chosen. Stock is known only where the page's
 * swatches say so (the open colour's sizes); other combinations stay "to be confirmed".
 */
function amazonTwister(html: string, sourceUrl: string, landing: {price?: number; available: boolean; availabilityKnown: boolean}) {
  const anchor = html.search(/"currentAsin"\s*:\s*"[A-Z0-9]{10}"/);
  if (anchor < 0) return;
  const selectedId = html.slice(anchor).match(/"currentAsin"\s*:\s*"([A-Z0-9]{10})"/)?.[1];
  const dimensions = jsonAfterKey(html, 'dimensions', anchor);
  const display = jsonAfterKey(html, 'dimensionValuesDisplayData', anchor);
  if (!selectedId || !Array.isArray(dimensions) || !dimensions.length || dimensions.length > 4 || !display || typeof display !== 'object') return;
  const dims = dimensions.map(value => clean(value));
  const unslash = (value: string) => clean(value.replace(/\\\//g, '/'));
  const rows = Object.entries(display as Record<string, unknown>)
    .filter((entry): entry is [string, unknown[]] => /^[A-Z0-9]{10}$/.test(entry[0]) && Array.isArray(entry[1]) && entry[1].length === dims.length)
    .map(([asin, values]) => ({asin, values: values.map(value => unslash(String(value ?? '')))}));
  if (rows.length < 2 || !rows.some(row => row.asin === selectedId)) return;
  // Swatches of the open page: `data-initiallyUnavailable` is the store's own stock answer for that exact ASIN.
  const stock = new Map<string, boolean>();
  for (const match of html.matchAll(/<li\b[^>]*\bdata-asin="([A-Z0-9]{10})"[^>]*\bdata-initiallyUnavailable="(true|false)"/gi)) stock.set(match[1], match[2] === 'false');
  const colorImagesRaw = jsonAfterKey(html, 'colorImages', Math.max(0, html.indexOf('"landingAsinColor"')));
  const galleries = new Map<string, string[]>();
  if (colorImagesRaw && typeof colorImagesRaw === 'object' && !Array.isArray(colorImagesRaw)) {
    for (const [color, list] of Object.entries(colorImagesRaw as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const gallery = dedupeSafeImages(list.map(item => {
        const image = item as Record<string, unknown>;
        return clean(image?.hiRes) || clean(image?.large);
      }).filter(Boolean), sourceUrl, 12);
      if (gallery.length) galleries.set(unslash(color), gallery);
    }
  }
  const colorAt = dims.indexOf('color_name') >= 0 ? dims.indexOf('color_name') : dims.findIndex(name => /^(style|pattern)_name$/.test(name));
  const sizeAt = dims.indexOf('size_name');
  const graphics = dims[colorAt] === 'style_name' && dims.includes('processor_description') && dims.includes('computer_memory_size')
    && rows.every(row => /^(?:RTX|GTX|RX)\s+\d{3,4}\b/i.test(row.values[colorAt]));
  const configNames: Record<string, string> = {processor_description: 'Processor', computer_memory_size: 'RAM', size_name: 'Screen', style_name: 'Graphics'};
  const visual = jsonAfterKey(html, 'visualDimensions', Math.max(0, html.indexOf('"landingAsinColor"')));
  const visualIndexes = Array.isArray(visual) ? visual.map(name => dims.indexOf(name)) : [];
  const usesVisualKey = visualIndexes.length > 0 && visualIndexes.every(index => index >= 0);
  const rest = dims.map((_, index) => index).filter(index => index !== colorAt && index !== sizeAt);
  const selectedRow = rows.find(row => row.asin === selectedId)!;
  const selectedColor = colorAt >= 0 ? selectedRow.values[colorAt] : undefined;
  // The store's own order of each dimension's values (sizes 4 … 14, colours as on the page).
  const order = jsonAfterKey(html, 'variationValues', anchor) as Record<string, unknown> | undefined;
  const rank = (index: number, value: string) => {
    const list = order && Array.isArray(order[dims[index]]) ? (order[dims[index]] as unknown[]).map(item => unslash(String(item ?? ''))) : [];
    const at = list.indexOf(value);
    return at < 0 ? list.length : at;
  };
  const sortKey = (row: {values: string[]}) => [colorAt, ...dims.map((_, index) => index).filter(index => index !== colorAt)].filter(index => index >= 0).map(index => rank(index, row.values[index]));
  const sorted = [...rows].sort((a, b) => {
    const open = Number(colorAt >= 0 && b.values[colorAt] === selectedColor) - Number(colorAt >= 0 && a.values[colorAt] === selectedColor);
    if (open) return open;
    const left = sortKey(a), right = sortKey(b);
    return left.reduce((diff, value, index) => diff || value - right[index], 0);
  });
  // A large listing (34 colours × 20 sizes) does not fit the 250-option bound: the open colour keeps all its sizes and
  // every other colour one option, the one its swatch links to. Choosing that colour loads its page, which brings
  // its own sizes the same way.
  const swatchAsins = new Set(stock.keys());
  const bounded = sorted.length <= 250 || colorAt < 0 ? sorted.slice(0, 250) : [
    ...sorted.filter(row => row.values[colorAt] === selectedColor),
    ...[...new Set(sorted.map(row => row.values[colorAt]))].filter(color => color !== selectedColor).map(color => {
      const ofColor = sorted.filter(row => row.values[colorAt] === color);
      return ofColor.find(row => swatchAsins.has(row.asin)) ?? ofColor[0];
    }),
  ].slice(0, 250);
  const variants: ProductVariant[] = bounded.map(({asin, values}) => {
    const color = colorAt >= 0 ? values[colorAt] || undefined : undefined;
    const sizeParts = [sizeAt, ...rest].filter(index => index >= 0).map(index => values[index]).filter(Boolean);
    const size = graphics ? undefined : sizeParts.join(' · ') || undefined;
    const own = asin === selectedId;
    // For these laptops Amazon's swatches describe compatibility with the selected processor/GPU, not stock
    // for another ASIN's full configuration. That option's own page will verify it when chosen.
    const known = own ? landing.availabilityKnown : !graphics && stock.has(asin);
    const key = usesVisualKey ? visualIndexes.map(index => values[index]).filter(Boolean).join(' ') : color;
    const gallery = key ? galleries.get(key) ?? (color ? galleries.get(color) : undefined) : undefined;
    return {
      id: asin,
      sourceUrl: `${new URL(sourceUrl).origin}/dp/${asin}?th=1&psc=1`,
      color,
      size,
      sizeLabel: !graphics && sizeAt >= 0 ? 'Размер' : undefined,
      options: dims.map((name, index) => ({name: (graphics ? configNames[name] : undefined) ?? amazonDimensionNames[name] ?? clean(name.replace(/_name$/, '').replace(/_/g, ' ')), value: values[index]})).filter(option => option.value),
      label: values.filter(Boolean).join(' · '),
      // An unknown combination stays offered (it exists as a child ASIN); the live check confirms it before the cart.
      available: own ? landing.available : graphics || (stock.get(asin) ?? true),
      availabilityKnown: known,
      price: own ? landing.price : undefined,
      image: gallery?.[0],
      ...(gallery?.length ? {images: gallery} : {}),
    };
  });
  // Export a group gallery only when its matched configurations agree. Every option keeps its own exact gallery.
  const byColor = new Map<string, string[] | null>();
  for (const variant of variants) {
    if (!variant.color || !variant.images?.length) continue;
    const existing = byColor.get(variant.color);
    if (existing === undefined) byColor.set(variant.color, variant.images);
    else if (existing && existing.join('\n') !== variant.images.join('\n')) byColor.set(variant.color, null);
  }
  const colorwayImages = [...byColor].flatMap(([color, images]) => images ? [{color, images}] : []);
  return {variants, colorwayImages, selectedId, selectedColor, graphics, complete: bounded.length === rows.length ? undefined : false};
}

/** Amazon storefronts read by extractAmazon: the currency and country are the storefront's own (amazon.de, 30.11.2026). */
const amazonStorefronts: Record<string, {currency: string; country: string}> = {'amazon.com': {currency: 'USD', country: 'США'}, 'amazon.de': {currency: 'EUR', country: 'Германия'}};

function extractAmazon(html: string, sourceUrl: string): Extracted | undefined {
  const source = new URL(sourceUrl);
  const storefront = amazonStorefronts[source.hostname.toLowerCase().replace(/^www\./, '')];
  if (!storefront) return;
  const title = clean(html.match(/id=["']productTitle["'][^>]*>([\s\S]*?)<\//i)?.[1] ?? html.match(/<meta\s+name=["']title["'][^>]*content=["']([^"']+)/i)?.[1]).slice(0, 140) || undefined;
  // amazon.de names its block corePrice_desktop / corePriceDisplay_desktop_feature_div and writes "€569.00" (/-/en/)
  // or "569,00 €" (German): the storefront fixes the currency, the number keeps its own separators.
  const coreStart = html.search(/id=["']corePrice(?:_feature_div|_desktop|Display_desktop_feature_div)["']/i);
  const core = coreStart >= 0 ? html.slice(coreStart, coreStart + 20_000) : storefront.currency === 'USD' ? html : '';
  // The mark stands before or after the number: "$129.99", "€569.00", "569,00 €", and for a visitor abroad Amazon's
  // converter may write "USD 612.34" — a price in another currency than the storefront's is not its price (8.12.2026).
  const priceMatch = core.match(/<span[^>]*class=["'][^"']*a-offscreen[^"']*["'][^>]*>\s*((?:US)?\$|€|£|USD|EUR|GBP)?\s*(\d[\d,.\s ]*)(€|EUR|£|GBP|USD)?/i);
  const amount = priceMatch ? number(priceMatch[2].trim()) : undefined;
  const mark = (priceMatch?.[1] ?? '') + (priceMatch?.[3] ?? '');
  const shown = /€|EUR/i.test(mark) ? 'EUR' : /£|GBP/i.test(mark) ? 'GBP' : /\$|USD/i.test(mark) ? 'USD' : undefined;
  const foreignCurrency = amount !== undefined && storefront.currency !== 'USD' && shown && shown !== storefront.currency ? shown : undefined;
  const price = foreignCurrency ? undefined : amount;
  const currency = price === undefined ? undefined : storefront.currency !== 'USD' ? storefront.currency : shown ?? 'USD';
  // Amazon hides the buy box when the session's delivery address is one it does not ship to.
  const notDispatched = /cannot be (?:dispatched|shipped) to your selected delivery location|kann nicht an den von dir ausgewählten Lieferort versendet werden/i.test(html);
  const imageTag = html.match(/<img[^>]+id=["']landingImage["'][^>]*>/i)?.[0] ?? '';
  const imageAttr = (name: string) => imageTag.match(new RegExp(`${name}=["']([^"']+)`, 'i'))?.[1]
    ?.replace(/&quot;/g, '"').replace(/&#x3D;|&#61;/g, '=').replace(/&amp;/g, '&');
  const dynamic = imageAttr('data-a-dynamic-image');
  const dynamicImages = dynamic ? (() => { try { return Object.keys(JSON.parse(dynamic)); } catch { return []; } })() : [];
  const images = [...new Set([imageAttr('data-old-hires'), imageAttr('src'), ...dynamicImages]
    .map(value => safeImage(value, sourceUrl)).filter((value): value is string => Boolean(value)))].slice(0, 12);
  if (!title && price === undefined && !images.length) return;
  // The brand byline: a text link ("Visit the adidas Store", "Brand: adidas") or, on premium brand pages, a logo whose
  // title says it. The wrapper's own attributes also contain `bylineInfo` and it starts with a <style> block.
  const bylineLink = clean(html.match(/<a\s[^>]*\bid=["']bylineInfo["'][^>]*>([\s\S]*?)<\/a>/i)?.[1]);
  const bylineLogo = html.match(/<img\s[^>]*\bid=["']brandLogoHiResByline["'][^>]*>/i)?.[0].match(/\btitle=["']([^"']{1,120})["']/i)?.[1] ?? '';
  const byline = bylineLink || clean(bylineLogo);
  const brand = (byline.match(/(?:Visit|Shop)\s+the\s+(.+?)\s+Store/i)?.[1] ?? byline.match(/^Brand:\s*(.+)$/i)?.[1] ?? byline).slice(0, 80) || 'Amazon';
  const category = inferProductCategory(title ?? '', brand);
  const unavailable = /id=["']availability["'][\s\S]{0,1200}(?:out of stock|currently unavailable|unavailable)/i.test(html);
  const availabilityBlock = /id=["']availability["']/i.test(html);
  const twister = title ? amazonTwister(html, sourceUrl, {price, available: !unavailable, availabilityKnown: availabilityBlock}) : undefined;
  const variants: ProductVariant[] = twister?.variants ?? (title ? [{label: 'Выбранный вариант', available: !unavailable, availabilityKnown: availabilityBlock, price, image: images[0]}] : []);
  const active = twister?.graphics ? variants.find(item => item.id === twister.selectedId) : undefined;
  const nameKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const configurationWords = new Set(active?.options?.map(option => nameKey(option.value)));
  const productName = active ? title?.split(/,\s*/).filter(part => !configurationWords.has(nameKey(part))).join(', ') || title : title;
  const warnings: string[] = ['Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.'];
  if (price === undefined) warnings.unshift(notDispatched ? 'Amazon не показал цену: на выбранный адрес доставки товар не продаётся. Укажите цену со страницы товара.'
    : foreignCurrency ? `Amazon показал цену в ${foreignCurrency}, а не в валюте магазина (${storefront.currency}): укажите цену со страницы товара.`
    : storefront.currency === 'USD' ? 'Цена не найдена в американском блоке Amazon: укажите её со страницы выбранного варианта.' : 'Цена не найдена в блоке цены Amazon: укажите её со страницы выбранного варианта.');
  if (unavailable) warnings.push('Amazon сообщает, что выбранный товар недоступен.');
  return {
    ...(twister ? {colorwayImages: twister.colorwayImages, selectedVariantId: twister.selectedId, selectedVariantColor: twister.selectedColor, variantScope: 'group' as const, variantsComplete: twister.complete} : {}),
    title: productName,
    brand,
    category,
    declarationDescription: declarationFor(category, productName ?? '', brand),
    image: images[0],
    images,
    price,
    currency,
    variants,
    warnings,
    sourceUrl,
    method: 'Amazon product data',
    country: storefront.country,
  };
}

/**
 * Nike product pages publish a bounded `__NEXT_DATA__` payload containing the
 * exact style code, gallery, price and size/SKU matrix. JSON-LD often omits
 * offer availability, so prefer this merchant-owned payload when it matches
 * the URL article code. No cookies or private Nike APIs are required.
 */
function extractNike(html: string, sourceUrl: string): Extracted | undefined {
  const source = new URL(sourceUrl);
  if (!/(^|\.)nike\.com$/i.test(source.hostname)) return;
  const match = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return;
  try {
    const root = JSON.parse(match[1]) as {props?: {pageProps?: Record<string, unknown>}};
    const page = root.props?.pageProps;
    const article = source.pathname.split('/').filter(Boolean).at(-1)?.replace(/\.html$/i, '').toUpperCase();
    const nikeImages = (candidate: Record<string, unknown>) => {
      const values = Array.isArray(candidate.contentImages) ? candidate.contentImages.map(value => {
        if (!value || typeof value !== 'object') return undefined;
        const properties = (value as Record<string, unknown>).properties;
        if (!properties || typeof properties !== 'object') return undefined;
        const record = properties as Record<string, unknown>;
        // Nike publishes several renditions for each gallery slot. Keep one
        // square image per slot rather than filling the carousel with repeats.
        return record.squarish ?? record.portrait;
      }) : [];
      return [...new Set(values.map(value => {
        if (!value || typeof value !== 'object') return undefined;
        return safeImage((value as Record<string, unknown>).url, sourceUrl);
      }).filter((value): value is string => Boolean(value)))].slice(0, 12);
    };
    const selected = page?.selectedProduct && typeof page.selectedProduct === 'object'
      ? page.selectedProduct as Record<string, unknown>
      : undefined;
    const groups = Array.isArray(page?.productGroups) ? page.productGroups : [];
    const groupedProducts = groups.map(group => {
      if (!group || typeof group !== 'object') return [];
      const values = (group as Record<string, unknown>).products;
      return values && typeof values === 'object' && !Array.isArray(values)
        ? Object.values(values as Record<string, unknown>).filter((value): value is Record<string, unknown> => Boolean(value && typeof value === 'object'))
        : [];
    });
    const products = groupedProducts.flat();
    const matchesArticle = (value: Record<string, unknown>) => {
      if (!article) return true;
      const styleCode = String(value.styleCode ?? '').trim().toUpperCase();
      const merchProductId = String(value.merchProductId ?? '').trim().toUpperCase();
      const rawPdpUrl = value.pdpUrl;
      const pdpCandidates = typeof rawPdpUrl === 'string'
        ? [rawPdpUrl]
        : rawPdpUrl && typeof rawPdpUrl === 'object'
          ? [
            (rawPdpUrl as Record<string, unknown>).url,
            (rawPdpUrl as Record<string, unknown>).path,
          ].filter((candidate): candidate is string => typeof candidate === 'string')
          : [];
      const pdpMatches = pdpCandidates.some(candidate => {
        try {
          const url = /^https:\/\//i.test(candidate)
            ? new URL(candidate)
            : candidate.startsWith('/') && !candidate.startsWith('//')
              ? new URL(candidate, source.origin)
              : undefined;
          if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || !/(^|\.)nike\.com$/i.test(url.hostname)) return false;
          const pdpArticle = url.pathname.split('/').filter(Boolean).at(-1)?.replace(/\.html$/i, '').toUpperCase();
          return pdpArticle === article;
        } catch {
          return false;
        }
      });
      return styleCode === article || merchProductId === article || pdpMatches;
    };
    const product = selected && matchesArticle(selected)
      ? selected
      : products.find(matchesArticle);
    if (!product) return;
    const info = product.productInfo && typeof product.productInfo === 'object' ? product.productInfo as Record<string, unknown> : {};
    const title = clean(info.fullTitle ?? info.title ?? product.displayStyle ?? product.styleCode).slice(0, 140) || undefined;
    const brands = Array.isArray(product.brands) ? product.brands.map(clean).filter(Boolean) : [];
    const brand = brands[0] || 'Nike';
    const priceData = product.prices && typeof product.prices === 'object' ? product.prices as Record<string, unknown> : {};
    const price = number(priceData.currentPrice ?? priceData.price ?? priceData.initialPrice);
    // Nike's full price before a sale: the cart and catalog show it struck through with the percent (owner, 12 October 2026).
    const initialPrice = number(priceData.initialPrice ?? priceData.fullPrice);
    const referencePrice = price !== undefined && initialPrice !== undefined && initialPrice > price ? initialPrice : undefined;
    const currency = clean(priceData.currency ?? (page?.locale && typeof page.locale === 'object' ? (page.locale as Record<string, unknown>).currency : undefined)).toUpperCase() || undefined;
    const category = inferProductCategory([title, clean(product.productType), ...(Array.isArray(product.taxonomyLabels) ? product.taxonomyLabels.map(clean) : [])].filter(Boolean).join(' '), brand);
    const images = nikeImages(product);
    const matchedGroup = article ? groupedProducts.find(items => items.some(matchesArticle)) : undefined;
    // Nike stores colorways as sibling products inside the matching product
    // group. Never borrow variants from another group (for example, recommendations).
    const colorways = (matchedGroup?.length
      ? [product, ...matchedGroup.filter(candidate => !matchesArticle(candidate))]
      : [product]).slice(0, 20);
    const imagesByColorway = new Map(colorways.map(colorway => [colorway, nikeImages(colorway)]));
    const galleriesByColor = new Map<string, string[]>();
    for (const colorway of colorways) {
      const color = clean(colorway.colorDescription ?? colorway.styleColor);
      const gallery = imagesByColorway.get(colorway) ?? [];
      if (!color || !gallery.length) continue;
      galleriesByColor.set(color, [...new Set([...(galleriesByColor.get(color) ?? []), ...gallery])].slice(0, 12));
    }
    const colorwayImages = [...galleriesByColor].map(([color, gallery]) => ({color, images: gallery}));
    const nikeUsSizeSystem = inferNikeFootwearSizeSystem({sourceUrl,currency,category,title});
    const sizeLabel = nikeUsSizeSystem ? `Nike US ${nikeUsSizeSystem}` : 'Размер';
    const variants: ProductVariant[] = colorways.flatMap(colorway => {
      const variantColor = clean(colorway.colorDescription ?? colorway.styleColor) || undefined;
      const variantPriceData = colorway.prices && typeof colorway.prices === 'object' ? colorway.prices as Record<string, unknown> : {};
      const selectedStyle = matchesArticle(colorway);
      const variantPrice = number(variantPriceData.currentPrice ?? variantPriceData.price ?? variantPriceData.initialPrice) ?? (selectedStyle ? price : undefined);
      const variantImages = imagesByColorway.get(colorway) ?? [];
      const variantImage = variantImages[0] ?? (selectedStyle ? images[0] : undefined);
      const rawSizes = Array.isArray(colorway.sizes) ? colorway.sizes.slice(0, 80) : [];
      return rawSizes.flatMap((raw): ProductVariant[] => {
        const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
        const label = clean(value.label ?? value.localizedLabel);
        const gtins = Array.isArray(value.gtins) ? value.gtins : [];
        const id = clean(gtins[0] && typeof gtins[0] === 'object' ? (gtins[0] as Record<string, unknown>).gtin : value.merchSkuId) || undefined;
        const status = clean(value.status).toUpperCase();
        if (!label) return [];
        return [{
          ...(id ? {id} : {}),
          sourceUrl: safeVariantSourceUrl(typeof colorway.pdpUrl==='string'?colorway.pdpUrl:embeddedObject(colorway.pdpUrl).url??embeddedObject(colorway.pdpUrl).path,sourceUrl),
          productId: clean(colorway.merchProductId ?? colorway.styleCode)||undefined,
          colorId: clean(colorway.styleCode)||undefined,
          options: [{name:'Color',value:variantColor??''},{name:sizeLabel,value:label}].filter(o=>o.value),
          images: variantImages,
          size: label,
          sizeLabel,
          ...(variantColor ? {color: variantColor} : {}),
          label: [variantColor, label].filter(Boolean).join(' · '),
          available: status === 'ACTIVE' || status === 'BUYABLE_BUY',
          availabilityKnown: Boolean(status),
          ...(variantPrice !== undefined ? {price: variantPrice} : {}),
          ...(variantImage ? {image: variantImage} : {}),
        }];
      });
    });
    const seenOptions = new Set<string>();
    const boundedVariants = variants.filter(value => {
      const key = `${value.id ?? ''}\u0000${value.color ?? ''}\u0000${value.size ?? ''}`;
      if (seenOptions.has(key)) return false;
      seenOptions.add(key);
      return true;
    }).slice(0, 80);
    if (!boundedVariants.length) return;
    const warnings = ['Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.', 'Вес с упаковкой нужно проверить.'];
    if (price === undefined) warnings.unshift('Цена не найдена в данных Nike: выберите конкретный вариант на странице магазина.');
    if (!boundedVariants.some(value => value.available)) warnings.push('Nike не указал доступный размер в текущем снимке.');
    return {title, brand, category, declarationDescription: declarationFor(category, title ?? '', brand), image: images[0], images, colorwayImages, selectedVariantColor: clean(product.colorDescription ?? product.styleColor) || undefined, price, ...(referencePrice !== undefined ? {referencePrice} : {}), currency, variants: boundedVariants, country: inferStorefrontCountry(sourceUrl, currency), warnings, sourceUrl, variantScope: matchedGroup?.length ? 'group' : 'color', variantsComplete: false, method: 'Nike product data', sku: clean(product.styleCode) || undefined};
  } catch {
    return;
  }
}

type AdidasApiRecord = Record<string, unknown>;

function extractAdidasImage(value: unknown, sourceUrl: string) {
  if (typeof value === 'string') return safeImage(value, sourceUrl);
  if (!value || typeof value !== 'object') return undefined;
  const record = value as AdidasApiRecord;
  return safeImage(record.src ?? record.url ?? record.contentUrl, sourceUrl);
}

/**
 * Adidas serves an Akamai challenge for server-side HTML requests, while its
 * public product/search JSON still contains the merchant price, gallery and
 * currently available size list. Keep this parser separate from JSON-LD so a
 * challenge page can never be presented as a successful import.
 */
/** The listing card of this article, or of another colour of the same model (its card lists this article among its colours). */
export function adidasListingFamily(listingValue: unknown, id: string): {item?: AdidasApiRecord; family?: AdidasApiRecord} {
  const raw = listingValue && typeof listingValue === 'object' ? (listingValue as AdidasApiRecord).raw as AdidasApiRecord | undefined : undefined;
  const itemList = raw?.itemList as AdidasApiRecord | undefined;
  const items = Array.isArray(itemList?.items) ? itemList.items.filter((value): value is AdidasApiRecord => Boolean(value && typeof value === 'object')) : [];
  const item = items.find(value => clean(value.productId ?? value.id) === id);
  const family = item ?? items.find(value => Array.isArray(value.colorVariations) && value.colorVariations.map(clean).includes(id));
  return {item, family};
}

const adidasGenders: Record<string, string> = {m: 'Men', w: 'Women', u: 'Unisex', k: 'Kids', j: 'Kids', y: 'Kids', b: 'Kids', g: 'Kids', i: 'Baby', men: 'Men', women: 'Women', unisex: 'Unisex', kids: 'Kids', youth: 'Kids', boys: 'Kids', girls: 'Kids', infant: 'Baby', infants: 'Baby', baby: 'Baby'};
/** Who the article is for, its kind and sport, when the product API names them (attribute_list) or the card's subtitle does. */
function adidasAspects(product: AdidasApiRecord, selected: AdidasApiRecord) {
  const attributes = [product.attribute_list, product.attributes, selected.attribute_list].find((value): value is AdidasApiRecord => Boolean(value && typeof value === 'object' && !Array.isArray(value))) ?? {};
  const list = (value: unknown) => (Array.isArray(value) ? value : [value]).map(clean).filter(Boolean).slice(0, 4).join(', ');
  const gender = list(attributes.gender ?? product.gender ?? selected.gender);
  return boundedAspects([
    {name: 'Department', value: adidasGenders[gender.toLowerCase()] ?? gender},
    {name: 'Type', value: list(attributes.productType ?? attributes.product_type)},
    {name: 'Category', value: list(attributes.category ?? product.category ?? selected.category)},
    {name: 'Sport', value: list(attributes.sport ?? attributes.sports)},
    {name: 'Product Line', value: list(attributes.brand ?? attributes.productLine)},
    {name: 'Style', value: clean(selected.subTitle)},
    {name: 'Closure', value: list(attributes.closure)},
    {name: 'Fit', value: list(attributes.fit)},
  ]);
}

export function extractAdidasProduct(productValue: unknown, listingValue: unknown, sourceUrl: string, siblingValues: unknown[] = []): Extracted | undefined {
  if (!productValue || typeof productValue !== 'object') return;
  const product = productValue as AdidasApiRecord;
  const id = clean(product.id ?? product.productId);
  const article = new URL(sourceUrl).pathname.split('/').filter(Boolean).at(-1)?.replace(/\.html$/i, '');
  if (!article || !id || id.toUpperCase() !== article.toUpperCase()) return;
  const {item, family} = adidasListingFamily(listingValue, id);
  const selected = item ?? product;
  const title = clean(product.name ?? selected.displayName ?? selected.altText).slice(0, 140) || undefined;
  const color = clean(product.color ?? selected.color) || undefined;
  const brand = 'adidas';
  const category = inferProductCategory([title, clean(product.category ?? selected.category), clean(selected.subTitle)].filter(Boolean).join(' '), brand);
  const aspects = adidasAspects(product, selected);
  const imageValues = [product.image, product.pdpImage, product.secondImage, ...(Array.isArray(product.images) ? product.images : []), selected.image, selected.secondImage, ...(Array.isArray(selected.images) ? selected.images : [])];
  const images = [...new Set(imageValues.map(value => extractAdidasImage(value, sourceUrl)).filter((value): value is string => Boolean(value)))].slice(0, 12);
  const price = number(selected.salePrice ?? product.salePrice ?? selected.price ?? product.price);
  const locale = new URL(sourceUrl).pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  const currency = ({us: 'USD', ca: 'CAD', gb: 'GBP', uk: 'GBP', de: 'EUR', es: 'EUR', fr: 'EUR', it: 'EUR', nl: 'EUR', pl: 'PLN', se: 'SEK', dk: 'DKK', no: 'NOK', tr: 'TRY', au: 'AUD', jp: 'JPY', ae: 'AED', qa: 'QAR', bh: 'BHD', om: 'OMR'} as Record<string, string>)[locale];
  // This article's own card lists its sizes in stock. When only another colour's card came back, its list is the
  // model's size run: offered, with stock to be confirmed by the live check.
  const sizeSource = item ?? family;
  const listedSizes = [...new Set((Array.isArray(sizeSource?.availableSizes) ? sizeSource.availableSizes : []).map(clean).filter(size => size && size.toLowerCase() !== 'hidden'))];
  // The card lists sizes in no order ("11 12.5 11.5 …"); numeric runs are put in order, others kept as given.
  const availableSizes = listedSizes.every(size => Number.isFinite(Number(size))) ? listedSizes.sort((a, b) => Number(a) - Number(b)) : listedSizes;
  // The API has returned both numeric and boolean orderability flags. An
  // explicit false from either source must not become a purchasable variant.
  const unavailable = selected.orderable === 0 || selected.orderable === false || product.orderable === 0 || product.orderable === false;
  const available = !unavailable;
  // An empty list alone does not establish that a generic, unsized option is
  // in stock; downstream ordering must treat that fallback as unconfirmed.
  const availabilityKnown = unavailable || (Boolean(item) && availableSizes.length > 0);
  const variants: ProductVariant[] = availableSizes.map(size => ({
    size,
    sizeLabel: 'Размер',
    color,
    colorId: id,
    label: [color, size].filter(Boolean).join(' · '),
    available,
    availabilityKnown,
    price,
    image: images[0],
  }));
  if (!variants.length) variants.push({label: color ?? 'Выбранный вариант', color, colorId: id, available, availabilityKnown, price, image: images[0]});
  // Other colours of the model: each its own article page, price and photos; sizes as the model's run, stock unconfirmed.
  const colorwayImages: ProductColorwayGallery[] = color && images.length ? [{color, colorId: id, images}] : [];
  const siblingUrl = (sibling: string) => { const url = new URL(sourceUrl); url.search = ''; url.hash = ''; url.pathname = url.pathname.replace(/[^/]+\.html$/i, `${sibling}.html`); return url.href; };
  for (const value of siblingValues.slice(0, 15)) {
    if (!value || typeof value !== 'object') continue;
    const sibling = value as AdidasApiRecord, siblingId = clean(sibling.id ?? sibling.productId), siblingColor = clean(sibling.color);
    if (!/^[A-Z0-9]{4,12}$/i.test(siblingId) || siblingId === id || !siblingColor || siblingColor === color || variants.some(variant => variant.colorId === siblingId)) continue;
    const siblingImages = [...new Set([...(Array.isArray(sibling.images) ? sibling.images : []), sibling.image].map(image => extractAdidasImage(image, sourceUrl)).filter((image): image is string => Boolean(image)))].slice(0, 12);
    const siblingPrice = number(sibling.salePrice ?? sibling.price);
    const siblingAvailable = !(sibling.orderable === 0 || sibling.orderable === false);
    if (siblingImages.length) colorwayImages.push({color: siblingColor, colorId: siblingId, images: siblingImages});
    for (const size of availableSizes.length ? availableSizes : [undefined]) variants.push({
      size, sizeLabel: size ? 'Размер' : undefined, color: siblingColor, colorId: siblingId, sourceUrl: siblingUrl(siblingId),
      label: [siblingColor, size].filter(Boolean).join(' · '),
      available: siblingAvailable, availabilityKnown: !siblingAvailable, price: siblingPrice, image: siblingImages[0],
    });
  }
  const warnings = ['Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.', 'Вес с упаковкой нужно проверить.'];
  if (!availableSizes.length) warnings.push('Adidas не отдал список размеров. Проверьте вариант на странице магазина.');
  if (price === undefined) warnings.unshift('Цена не найдена в данных Adidas: укажите её со страницы выбранного варианта.');
  if (!available) warnings.push('Adidas сообщает, что товар сейчас недоступен.');
  const country = inferStorefrontCountry(sourceUrl, currency);
  return {
    title,
    brand,
    category,
    declarationDescription: declarationFor(category, title ?? '', brand),
    image: images[0],
    images,
    price,
    currency,
    variants,
    country,
    warnings,
    sourceUrl,
    ...(aspects ? {aspects} : {}),
    sku: id, variantScope: colorwayImages.length > 1 ? 'group' : 'color', variantsComplete: false,
    ...(colorwayImages.length > 1 ? {colorwayImages, selectedVariantColor: color} : {}),
    method: 'Adidas product data',
  };
}

export function inferStorefrontCountry(sourceUrl: string, currency?: string) {
  const url = new URL(sourceUrl);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  // A country domain, a country subdomain or a region in the path (lib/importer/storefront-region.ts, 8.12.2026).
  const region = storefrontRegion(url);
  if (region) return region.country;
  const usStores = new Set([
    "apple.com", "amazon.com", "ebay.com", "nike.com", "adidas.com", "bestbuy.com",
    "walmart.com", "target.com", "nordstrom.com", "nordstromrack.com", "macys.com",
    "sephora.com", "ulta.com", "bhphotovideo.com", "adorama.com", "newegg.com",
    "kith.com", "footlocker.com", "zappos.com", "allbirds.com", "satechi.com",
    "victoriassecret.com", "newbalance.com",
    "usa.tommy.com", "us.puma.com", "gap.com", "converse.com", "vans.com", "skechers.com",
    "crocs.com", "columbia.com", "underarmour.com", "ralphlauren.com", "carters.com", "shop.simon.com",
  ]);
  if (usStores.has(host)) return "США";
  if (currency === "RON") return "Румыния";
  return undefined;
}

/** Display-only size-region hint inferred from a known storefront locale. */
export function inferSizeRegion(sourceUrl: string, currency?: string): 'US' | 'UK' | 'EU' | undefined {
  let country: string | undefined;
  try {
    country = inferStorefrontCountry(sourceUrl, currency);
  } catch {
    return undefined;
  }
  if (country === 'США') return 'US';
  if (country === 'Великобритания') return 'UK';
  if (['Испания', 'Германия', 'Франция', 'Италия', 'Румыния', 'Нидерланды', 'Бельгия', 'Австрия', 'Ирландия', 'Швейцария', 'Польша', 'Швеция', 'Дания', 'Чехия', 'Турция'].includes(country ?? '')) return 'EU';
  return undefined;
}

export function isConfirmedUnavailableVariant(variant: Pick<ProductVariant, 'available' | 'availabilityKnown'>): boolean {
  return variant.availabilityKnown === true && !variant.available;
}

function extractZara(html: string, sourceUrl: string) {
  if (!/(^|\.)zara\.com$/i.test(new URL(sourceUrl).hostname)) return undefined;
  const config = assignedJson(html, "appConfig");
  const payload = assignedJson(html, "viewPayload");
  if (!config || !payload) return undefined;
  const product = payload.product as
    | { name?: string; detail?: { colors?: ZaraColor[] } }
    | undefined;
  const colors = product?.detail?.colors;
  if (!colors?.length) return undefined;
  const source = new URL(sourceUrl), selectedId = Number(source.searchParams.get("v1"));
  const linkedColor = colors.find((c) => c.productId === selectedId);
  const missingSelectedColor = source.searchParams.has('v1') && (!linkedColor || source.searchParams.getAll('v1').length !== 1);
  const selected: ZaraColor = missingSelectedColor ? {} : linkedColor ?? colors[0];
  const formatter = config.formatterConfig as
    | { currency?: string; currencyDecimals?: number }
    | undefined;
  const currency = clean(formatter?.currency).toUpperCase() || undefined;
  const decimals = formatter?.currencyDecimals ?? -2;
  const divisor = decimals < 0 ? 10 ** -decimals : 1;
  const rawPrice = selected.price ?? selected.sizes?.find((s) => s.price)?.price;
  const price = rawPrice === undefined ? undefined : rawPrice / divisor;
  const variants = missingSelectedColor ? [] : colors.flatMap((color) => {
    const colorMedia = color.xmedia?.find((m) =>
      Boolean(m.extraInfo?.deliveryUrl ?? m.url),
    );
    const colorImage = safeImage(
      colorMedia?.extraInfo?.deliveryUrl ??
        colorMedia?.url?.replace("{width}", "1024"),
      sourceUrl,
    );
      return (color.sizes?.length ? color.sizes : [{ name: "Стандартный" }]).map(
      (size) => ({
        id: size.sku == null ? (size.id===undefined?undefined:String(size.id)) : String(size.sku),
        productId: color.productId===undefined?undefined:String(color.productId),
        colorId: color.productId===undefined?undefined:String(color.productId),
        options: [{name:'Color',value:clean(color.name)},{name:'Size',value:clean(size.name)}].filter(o=>o.value),
        images: (color.xmedia??[]).map(media=>safeImage(media.extraInfo?.deliveryUrl??media.url?.replace('{width}','1024'),sourceUrl)).filter((v):v is string=>Boolean(v)).slice(0,12),
        size: clean(size.name) || undefined,
        color: clean(color.name) || undefined,
        label: [clean(color.name), clean(size.name)].filter(Boolean).join(" · "),
        available: /^(?:in_stock|low_on_stock)$/i.test(size.availability ?? ""),
        availabilityKnown: /^(?:in_stock|low_on_stock|out_of_stock|coming_soon)$/i.test(size.availability ?? ''),
        price: size.price === undefined ? undefined : size.price / divisor,
        image: colorImage,
      }),
    );
  });
  const media = selected.xmedia?.find((m) =>
    Boolean(m.extraInfo?.deliveryUrl ?? m.url),
  );
  const rawImage =
    media?.extraInfo?.deliveryUrl ?? media?.url?.replace("{width}", "1024");
  const countryCode = clean(config.storeCountryCode).toUpperCase();
  return {
    title: clean(product?.name).slice(0, 140) || undefined,
    missingSelectedColor,
    brand: "Zara",
    image: safeImage(rawImage, sourceUrl),
    images: (selected.xmedia ?? []).map(media => safeImage(media.extraInfo?.deliveryUrl ?? media.url?.replace('{width}', '1024'), sourceUrl)).filter((value): value is string => Boolean(value)).slice(0, 12),
    price,
    currency,
    variants: variants.filter((v) => v.label).slice(0, 80),
    colorwayImages: colors.map(color=>({color:clean(color.name),colorId:color.productId===undefined?undefined:String(color.productId),images:(color.xmedia??[]).map(media=>safeImage(media.extraInfo?.deliveryUrl??media.url?.replace('{width}','1024'),sourceUrl)).filter((v):v is string=>Boolean(v)).slice(0,12)})).filter(gallery=>gallery.color&&gallery.images.length),
    selectedVariantColor: clean(selected.name) || undefined,
    country: regionNames[countryCode],
  };
}

export function extractProduct(html: string, sourceUrl: string): Extracted {
  const shopify = extractShopifyHtml(html, sourceUrl);
  if (shopify) return shopify;
  const zalando = extractZalandoProduct(html, sourceUrl);
  if (zalando) return zalando;
  const macys = extractMacysProduct(html, sourceUrl, { safeImage, inferCategory: inferProductCategory, declarationFor });
  if (macys) return macys;
  const sephora = extractSephoraProduct(html, sourceUrl, { safeImage, inferCategory: inferProductCategory, declarationFor });
  if (sephora) return sephora;
  const walmart = extractWalmartProduct(html, sourceUrl, { safeImage, inferCategory: inferProductCategory, declarationFor });
  if (walmart) return walmart;
  const charlotteTilbury = extractCharlotteTilburyProduct(html, sourceUrl, { safeImage, declarationFor });
  if (charlotteTilbury) return charlotteTilbury;
  const mango = extractMangoProduct(html, sourceUrl, { safeImage, inferCategory: inferProductCategory, declarationFor });
  if (mango) return mango;
  const gapInc = extractGapIncProduct(html, sourceUrl, { safeImage, inferCategory: inferProductCategory, declarationFor });
  if (gapInc) return gapInc;
  const ulta = extractUltaProduct(html, sourceUrl, { safeImage, inferCategory: inferProductCategory, declarationFor });
  if (ulta) return ulta;
  const anker = extractAnker(html, sourceUrl);
  if (anker) return anker;
  const amazon = extractAmazon(html, sourceUrl);
  if (amazon) return amazon;
  const nike = extractNike(html, sourceUrl);
  if (nike) return nike;
  const priorityEmbedded = extractPriorityEmbedded(html, sourceUrl);
  if (priorityEmbedded) return priorityEmbedded;
  const meta: Record<string, string> = {};
  const metaImages: string[] = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const a: Record<string, string> = {};
    // Minified pages drop the quotes: <meta property=og:price:amount content=129.99>.
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+?)(?=\s|\/?>))/g))
      a[m[1].toLowerCase()] = clean(m[2] ?? m[3] ?? m[4]);
    const key = a.property ?? a.name ?? a.itemprop;
    if (key && a.content) {
      meta[key.toLowerCase()] = a.content;
      if (/^(og:image(?::secure_url)?|twitter:image)$/i.test(key) && metaImages.length < 32) metaImages.push(a.content);
    }
  }

  // JSON-LD has no fixed shape; traversal is bounded by depth and node count.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nodes: Record<string, any>[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (x: any, depth = 0) => {
    if (depth > 15 || nodes.length > 4000 || !x || typeof x !== "object") return;
    if (Array.isArray(x)) for (const y of x) walk(y, depth + 1);
    else {
      nodes.push(x);
      for (const y of Object.values(x)) walk(y, depth + 1);
    }
  };
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*(?:["']\s*application\/ld\+json\s*["']|application\/ld\+json(?=[\s>]))[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    const parsed = structuredJson(match[1]);
    if (parsed !== undefined) walk(parsed);
  }

  // Set once the page's products are known: a page with exactly one Product may give it the bare article address
  // (Pull&Bear: offers.url without the ?cS= colour the link carries, 30.11.2026).
  let soleProductPage = false;
  /** 'same' — the listing itself; 'refines' — the same article with more of its options chosen (a size of the linked
   *  colour); 'broader' — the same article with fewer options than the link. */
  const listingRelation = (value: unknown): 'same' | 'refines' | 'broader' | undefined => {
    if (sameNorthFaceArticle(value, sourceUrl)) return 'same';
    if (typeof value !== 'string') return undefined;
    try {
      const candidate = new URL(value, sourceUrl), source = new URL(sourceUrl);
      if (candidate.protocol !== 'https:' || candidate.username || candidate.password || candidate.port) return undefined;
      for (const u of [candidate, source]) {
        u.hostname = u.hostname.replace(/^www\./, '');
        u.pathname = u.pathname.replace(/\/$/, '') || '/';
        for (const key of [...u.searchParams.keys()]) if (/^(utm_.+|gclid|fbclid|variant)$/i.test(key)) u.searchParams.delete(key);
        // Lululemon's "fp=1" only marks a page opened from a listing; JSON-LD sizes never carry it (30.11.2026).
        if (u.hostname === 'shop.lululemon.com') u.searchParams.delete('fp');
        u.searchParams.sort();
      }
      if (candidate.origin !== source.origin || candidate.pathname !== source.pathname) return undefined;
      if (candidate.search === source.search) return 'same';
      const within = (a: URL, b: URL) => [...a.searchParams].every(([key, item]) => b.searchParams.getAll(key).includes(item));
      if (source.search && within(source, candidate)) return 'refines';
      if (within(candidate, source)) return 'broader';
      return undefined;
    } catch { return undefined; }
  };
  /** The page's own address (`<link rel="canonical">` or og:url, on the link's host), taken as the link only when no
   *  product on the page names the link itself: Apple's buy pages describe the product at the carrier option's
   *  address (…/256gb-silver → …/256gb-silver-unlocked) and declare that address canonical (10.12.2026). */
  let pageAlias: string | undefined;
  const isPageAlias = (value: unknown) => {
    if (!pageAlias || typeof value !== 'string') return false;
    try {
      const candidate = new URL(value, sourceUrl), alias = new URL(pageAlias);
      const host = (url: URL) => url.hostname.replace(/^www\./, ''), path = (url: URL) => url.pathname.replace(/\/$/, '') || '/';
      return candidate.protocol === 'https:' && host(candidate) === host(alias) && path(candidate) === path(alias) && candidate.search === alias.search;
    } catch { return false; }
  };
  const sameListing = (value: unknown) => {
    const relation = listingRelation(value);
    return relation === 'same' || relation === 'broader' && soleProductPage || isPageAlias(value);
  };
  /** A link without a query and an address of the same page that chooses an option in its query (`?color=166`,
   *  `?size=39&system=EU`): that page with one of its options. Used only for the linked product's own offers and sizes. */
  const refinesBareLink = (value: unknown) => {
    if (typeof value !== 'string') return false;
    try {
      const candidate = new URL(value, sourceUrl), source = new URL(sourceUrl);
      if (source.search || !candidate.search || candidate.protocol !== 'https:' || candidate.username || candidate.password || candidate.port) return false;
      const host = (url: URL) => url.hostname.replace(/^www\./, ''), path = (url: URL) => url.pathname.replace(/\/$/, '') || '/';
      return host(candidate) === host(source) && path(candidate) === path(source);
    } catch { return false; }
  };
  // Sephora US and Spain put product JSON-LD in a script without the usual
  // type attribute. Accept only these exact storefront hosts and the exact
  // listing URL; recommendations must never supply another item's price.
  const source = new URL(sourceUrl);
  const sourceHost = source.hostname.replace(/^www\./, '');
  const casioWatch = casioUkWatchModel(source);
  if (sourceHost === 'sephora.com' || sourceHost === 'sephora.es') {
    for (const match of html.matchAll(/<script\b(?=[^>]*\bid\s*=\s*["']linkJSON["'])[^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const parsed = JSON.parse(match[1]);
        const candidates = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [parsed];
        for (const candidate of candidates) {
          if (!candidate || typeof candidate !== 'object' || ![candidate['@type']].flat().some((type: unknown) => type === 'Product' || type === 'ProductGroup')) continue;
          const offerUrls = [candidate.offers].flat().map((offer: unknown) => offer && typeof offer === 'object' ? (offer as Record<string, unknown>).url : undefined);
          if ([candidate.url, candidate['@id'], ...offerUrls].some(sameListing)) walk(candidate);
        }
      } catch { /* Keep editable Open Graph fallback. */ }
    }
  }
  const productNodes = nodes.filter(n => [n['@type']].flat().some(t => t === 'Product' || t === 'ProductGroup'));
  soleProductPage = productNodes.length === 1;
  const declaredPage = html.match(/<link\b[^>]*\brel\s*=\s*["']?canonical\b[^>]*>/i)?.[0].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] ?? meta['og:url'];
  // Calvin Klein's European stores spell the key "Offers" (8.12.2026): the same offers, read as such.
  for (const node of productNodes) if (node.offers === undefined && node.Offers !== undefined) node.offers = node.Offers;
  const offerUrls = (node: Record<string, unknown>) => [node.offers].flat().map(offer =>
    offer && typeof offer === 'object' ? (offer as Record<string, unknown>).url : undefined);
  // The page a product is the main entity of (Lacoste names the default colour in `url` and the bare page here, 8.12.2026).
  const mainEntityPage = (node: Record<string, unknown>) => {
    const page = node.mainEntityOfPage;
    return typeof page === 'string' ? page : page && typeof page === 'object' ? (page as Record<string, unknown>)['@id'] : undefined;
  };
  const matchesNode = (node: Record<string, unknown>) =>
    sameListing(node.url) || sameListing(node['@id']) || sameListing(mainEntityPage(node)) || offerUrls(node).some(sameListing);
  // Only an address counts as one: Geox publishes `"url": {}` on its offer (8.12.2026), which names no page.
  const address = (value: unknown) => typeof value === 'string' && value.trim() !== '';
  const hasListingUrl = (node: Record<string, unknown>) => address(node.url) || address(node['@id']) || address(mainEntityPage(node)) || offerUrls(node).some(address);
  // A group at the article's bare address whose children carry the link's options and more (Lululemon ?color=).
  const refinedByChildren = (node: Record<string, unknown>) => Array.isArray(node.hasVariant)
    && [node.url, node['@id']].some(value => listingRelation(value) === 'broader')
    && node.hasVariant.some((child: Record<string, unknown>) => child && [child.url, ...offerUrls(child)].some(value => listingRelation(value) === 'refines'));
  // An ItemList can give its recommendations fragment IDs on the current page. Only a product or offer URL
  // that identifies this page can override its explicit SearchResultsPage or CollectionPage declaration.
  if (declaredPage && !productNodes.some(matchesNode)) {
    try {
      const page = new URL(declaredPage.replace(/&amp;/g, '&'), sourceUrl), host = (url: URL) => url.hostname.replace(/^www\./, '');
      if (page.protocol === 'https:' && host(page) === sourceHost) pageAlias = page.href;
    } catch { /* not an address */ }
  }
  const declaresCollection = nodes.some(node => [node['@type']].flat().some(type =>
    typeof type === 'string' && /(?:^|\/)(?:CollectionPage|SearchResultsPage)$/.test(type)) && sameListing(node.url));
  if (declaresCollection && !/^product(?:\.|$)/i.test(meta['og:type'] ?? '') && !productNodes.some(node =>
    [node.url, ...offerUrls(node)].some(value => typeof value === 'string' && !value.trimStart().startsWith('#') && sameListing(value)))) {
    throw new ProductPageRequiredError();
  }

  // Recommendation products can precede the actual product in JSON-LD. Keep a
  // matched parent group so its full option matrix survives the selection.
  // Casio watch links select a specific model; a product without a URL cannot identify it.
  const groupNode = productNodes.find(n => Array.isArray(n.hasVariant) && n.hasVariant.length > 0 && (matchesNode(n) || refinedByChildren(n) || n.hasVariant.some((child: Record<string, unknown>) => child && matchesNode(child))))
    ?? productNodes.find(n => [n['@type']].flat().includes('Product') && matchesNode(n))
    ?? productNodes.find(matchesNode)
    ?? (!casioWatch ? productNodes.find(n => !hasListingUrl(n) && (!Array.isArray(n.hasVariant) || !n.hasVariant.some((child: Record<string, unknown>) => child && hasListingUrl(child)))) : undefined);
  // Vans publishes the option matrix in ProductGroup and the base offer/gallery
  // in a separate exact-URL Product. Merge only that explicitly matching parent.
  const groupChildren = Array.isArray(groupNode?.hasVariant) ? groupNode.hasVariant : [];
  const exactParent = groupChildren.length ? productNodes.find(n => !groupChildren.includes(n) && [n['@type']].flat().includes('Product') && matchesNode(n)) : undefined;
  const quoteParent = groupNode && (matchesNode(groupNode) || !hasListingUrl(groupNode)) && groupNode.offers !== undefined ? groupNode : exactParent;
  // The linked product's own offers may name an option the bare link leaves open (Lacoste's `?color=166`): still its offers.
  const ownOffer = (value: unknown) => !address(value) || sameListing(value) || refinesBareLink(value);
  // A product whose own address is the link and which has one offer: that offer is its price, whatever address the offer
  // names (Foot Locker UK drops the /en/ of the page from it, 8.12.2026).
  const parentOfferList = [quoteParent?.offers].flat().filter(offer => offer && typeof offer === 'object');
  const soleOwnOffer = parentOfferList.length === 1 && Boolean(quoteParent) && [quoteParent?.url, quoteParent?.['@id'], quoteParent ? mainEntityPage(quoteParent) : undefined].some(sameListing);
  const parentOffers = parentOfferList.filter(offer => soleOwnOffer || ownOffer(offer.url));
  const group: typeof groupNode = groupNode && exactParent && exactParent !== groupNode
    ? {...exactParent, ...groupNode, offers: parentOffers, image: groupNode.image ?? exactParent.image, brand: groupNode.brand ?? exactParent.brand}
    : groupNode ? {...groupNode,offers:parentOffers} : undefined;
  // ProductGroup pages (including Nike) may put all price data on size/color children.
  // Only use children for the exact linked listing, never a different recommended color.
  // Levi's nests a stray array among the children; only product records count.
  const allChildren = Array.isArray(group?.hasVariant) ? group.hasVariant.filter((child: Record<string, unknown>) => child && typeof child === 'object' && !Array.isArray(child)) : [];
  const groupIdentifiesListing = Boolean(group && (matchesNode(group) || refinedByChildren(group) || allChildren.some((child: Record<string, unknown>) => matchesNode(child))));
  const children = allChildren.filter((child: Record<string, unknown>) => {
    if (!child || typeof child !== 'object') return false;
    const childOffers = [child.offers].flat() as Record<string, unknown>[];
    const childHasExactUrl = sameListing(child.url) || sameListing(child['@id']) || childOffers.some(item => sameListing(item?.url));
    // ProductGroup children without individual URLs still belong to the
    // exact matched parent. Do not add siblings from an unrelated recommendation.
    // Lululemon prices each colour: a link that names the colour (?color=) keeps that colour's sizes (30.11.2026).
    const childRefinesLink = groupIdentifiesListing && [child.url, ...childOffers.map(item => item?.url)].some(value => listingRelation(value) === 'refines');
    return childHasExactUrl || childRefinesLink || groupIdentifiesListing && !hasListingUrl(child);
  });
  const requestedVariants = new URL(sourceUrl).searchParams.getAll('variant');
  const selectedVariantId = requestedVariants.length === 1 ? requestedVariants[0] : undefined;
  const childQuote = (child: Record<string, unknown>) => {
    const childOffer = [child.offers].flat()[0] as Record<string, unknown> | undefined;
    const quote = offerQuote(childOffer);
    return {price: number(quote.price), currency: clean(quote.currency).toUpperCase()};
  };
  const firstQuote = children.length ? childQuote(children[0]) : undefined;
  const uniformChild = firstQuote?.price !== undefined && /^[A-Z]{3}$/.test(firstQuote.currency)
    && children.every((child: Record<string, unknown>) => {
      const quote = childQuote(child);return quote.price === firstQuote.price && quote.currency === firstQuote.currency;
    }) ? children[0] : undefined;
  const linkedChildren = children.filter((child: Record<string, unknown>) => [child.url, ...[child.offers].flat().map((o) => (o as Record<string, unknown>)?.url)].some(value => {
    try {
      if (!selectedVariantId || typeof value !== 'string') return false;
      const candidateVariants = new URL(value, sourceUrl).searchParams.getAll('variant');
      return candidateVariants.length === 1 && candidateVariants[0] === selectedVariantId;
    } catch { return false; }
  }));
  const missingRequestedVariant = allChildren.length > 0 && requestedVariants.length > 0 && linkedChildren.length !== 1;
  const selectedChild = requestedVariants.length > 0 ? linkedChildren.length === 1 ? linkedChildren[0] : undefined : children.length === 1 ? children[0] : uniformChild;
  const metadataChild = selectedChild ?? (missingRequestedVariant ? undefined : children[0]);
  const p = metadataChild ? { ...group, ...metadataChild, brand: metadataChild.brand ?? group?.brand } : group;
  // New Balance: the group itself is the linked listing and its sizes carry their own URLs. When every size has the
  // same price and currency, that is the listing's price; the sizes stay options, none is preselected.
  // Only when the group is the page's sole product: a separate Product (Vans' exact parent) decides the price itself.
  // A Product that declares itself a variant of this group (ECCO's second @graph node: one size, isVariantOf the group's
  // @id, 8.12.2026) is one of the group's own, not another product.
  const ownVariant = (node: Record<string, unknown>) => {
    const parent = embeddedObject(node.isVariantOf)['@id'] ?? node.isVariantOf;
    return Boolean(groupNode) && (typeof parent === 'string' && parent !== '' && parent === groupNode?.['@id']
      || node.inProductGroupWithID !== undefined && groupNode?.productGroupID !== undefined && String(node.inProductGroupWithID) === String(groupNode.productGroupID));
  };
  const soleGroup = Boolean(groupNode) && productNodes.every(node => node === groupNode || groupChildren.includes(node) || ownVariant(node));
  // When the group lists every colour and the link's path names one (ECCO's /430004/01001, its sizes ?size=39), the
  // listing's own sizes are the children on that page (8.12.2026); otherwise all of them, as before.
  const pageSizes = allChildren.filter((child: Record<string, unknown>) => [child.url, ...[child.offers].flat().map(offer => (offer as Record<string, unknown> | undefined)?.url)].some(refinesBareLink));
  const ownSizes = soleGroup && !children.length && !requestedVariants.length && group && (sameListing(group.url) || sameListing(group['@id'])) ? pageSizes.length ? pageSizes : allChildren : [];
  const ownQuote = ownSizes.length ? childQuote(ownSizes[0]) : undefined;
  const ownSizesOffer = ownQuote?.price !== undefined && /^[A-Z]{3}$/.test(ownQuote.currency)
    && ownSizes.every((child: Record<string, unknown>) => { const quote = childQuote(child); return quote.price === ownQuote.price && quote.currency === ownQuote.currency; })
    ? [ownSizes[0].offers].flat()[0] : undefined;
  const groupOffers = [group?.offers].flat().filter(Boolean);
  const declaredOffers = selectedChild ? selectedChild.offers : groupOffers.length || !ownSizesOffer ? group?.offers : {...ownSizesOffer, url: undefined};
  // An AggregateOffer that lists its offers is read as those offers; the aggregate's currency fills in theirs.
  const soleOffer = Array.isArray(declaredOffers) ? declaredOffers.length === 1 ? declaredOffers[0] : undefined : declaredOffers;
  const aggregateList = soleOffer && typeof soleOffer === 'object' && soleOffer['@type'] === 'AggregateOffer' && Array.isArray(soleOffer.offers)
    ? (soleOffer.offers as unknown[]).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)) : [];
  const offers = aggregateList.length ? aggregateList.map(item => ({priceCurrency: soleOffer.priceCurrency, ...item})) : declaredOffers;
  const offer = Array.isArray(offers) ? offers[0] : offers;
  const quote = offerQuote(offer);
  // A "range" with one value (lowPrice = highPrice, or a single offer) is that price; a real range stays unquoted.
  const aggregatePrice = offer?.['@type'] === 'AggregateOffer' && quote.price === undefined && number(offer.lowPrice) !== undefined
    && (number(offer.lowPrice) === number(offer.highPrice) || Number(offer.offerCount) === 1) ? offer.lowPrice : undefined;
  // Microdata (itemprop="price") counts only when the page has exactly one Product scope: never a recommendation's.
  // …and when that scope names an article (productID/sku/url), it must be the linked one: a redirect or an outdated
  // link never borrows another article's price. Read only when nothing else gave a price (a 6 MB page is not scanned
  // on every import), and a tag ends at the next "<" too, so a stray "<a" in a script never scans to a distant ">".
  let microdataScope: boolean | undefined;
  const microdataUsable = () => microdataScope ??= (() => {
    if (!/\bitemprop\b/i.test(html) || (html.match(/itemtype\s*=\s*["']?https?:\/\/schema\.org\/Product(?=["'\s>])/gi)?.length ?? 0) !== 1) return false;
    const scopeIds = [...html.matchAll(/<[a-z]+\b[^<>]*\bitemprop\s*=\s*["']?(?:productID|sku|url)["']?(?=[\s/>])[^<>]*>/gi)]
      .flatMap(match => [...match[0].matchAll(/\b(?:content|href|data-product-id)\s*=\s*["']?([^"'\s>]+)/gi)].map(value => value[1]));
    const linkedIds = sourceProductIds(sourceUrl);
    return !scopeIds.length || scopeIds.some(value => sameListing(value) || linkedIds.has(value.toLowerCase()));
  })();
  const microdata = (name: string) => microdataUsable() ? meta[name.toLowerCase()] ?? microdataContent(html, name) : undefined;
  const details = offer?.shippingDetails;
  const ship = Array.isArray(details) ? details[0] : details;
  const rate = ship?.shippingRate;
  const shipping = number(rate?.value ?? rate?.price);
  const destination = ship?.shippingDestination?.addressCountry;
  const zara = extractZara(html, sourceUrl);
  const images = zara?.missingSelectedColor ? [] : dedupeSafeImages([zara?.image, ...(zara?.images ?? []), ...[exactParent?.image].flat(), ...[p?.image].flat(), ...metaImages], sourceUrl);
  const image = images[0];
  const price = zara?.missingSelectedColor || missingRequestedVariant ? undefined :
    zara?.price ??
    number(
      quote.price ??
        aggregatePrice ??
        meta["product:price:amount"] ??
        meta["og:price:amount"] ??
        microdata("price"),
    );
  const currency =
    zara?.currency ??
    (clean(
      quote.currency ??
        meta["product:price:currency"] ??
        meta["og:price:currency"] ??
        microdata("priceCurrency"),
    ).toUpperCase() || (firstQuote && /^[A-Z]{3}$/.test(firstQuote.currency) && children.every((child: Record<string, unknown>) => childQuote(child).currency === firstQuote.currency) ? firstQuote.currency : undefined)
      || (sourceHost === 'newbalance.com' && ownQuote && /^[A-Z]{3}$/.test(ownQuote.currency) && ownSizes.every(child => childQuote(child).currency === ownQuote.currency) ? ownQuote.currency : undefined));
  // Douglas and some pharmacies put the pack size ("30 ML", "50 g") into the JSON-LD name; the page title names the product.
  const sizeOnlyName = /^\s*\d+(?:[.,]\d+)?\s*(?:ml|mL|cl|l|g|gr|kg|mg|oz|fl\.?\s?oz|мл|г|шт|uds?\.?|pcs?)\.?\s*$/i;
  const ldName = typeof p?.name === "string" && !sizeOnlyName.test(p.name) ? p.name : undefined;
  // When the structured name was only a size, the page heading beats the SEO <title> ("… ✔️ dulzura | DOUGLAS").
  const headingName = typeof p?.name === "string" && ldName === undefined ? html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] : undefined;
  const title =
    (zara?.title ??
      clean(
        ldName ??
          meta["og:title"] ??
          meta["twitter:title"] ??
          headingName ??
          html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1],
      ).slice(0, 140)) || undefined;
  const gross = parseWeight(p?.shippingWeight);
  const net = parseWeight(p?.weight);
  const loc =
    offer?.availableAtOrFrom?.address?.addressCountry ??
    p?.offers?.shippingOrigin?.addressCountry;
  const rawBrand = p?.brand;
  const structuredBrand =
    (zara?.brand ??
      clean(
        typeof rawBrand === "object" && rawBrand
          ? ((rawBrand as Record<string, unknown>).name ??
              (rawBrand as Record<string, unknown>).label)
          : rawBrand,
      ).slice(0, 80)) || undefined;
  // A Shopify vendor or JSON-LD brand can be the store's internal handle ("beta-anker-us"): the page's site name instead.
  const brand = zara?.brand ?? (structuredBrand ? readableBrand(structuredBrand, sourceUrl, {siteName: meta["og:site_name"], shopHandle: shopifyShopHandle(html)}) : new URL(sourceUrl).hostname.replace(/^www\./, ""));
  // The page's own breadcrumbs name the department ("Coats & Jackets"); the title and the top-level
  // category ("Men's Fashion, Shoes & Accessories") are only a guess when the crumbs say nothing.
  const category = casioWatch ? 'Аксессуары' : breadcrumbCategory(nodes) ?? inferProductCategory(
    [title, clean(p?.category), clean(p?.description)].filter(Boolean).join(" "),
    brand,
  );
  const genericAxes = p ? embeddedVariantAxes(p as EmbeddedRecord) : {color: '', size: '', sizeLabel: undefined};
  const namedOptionValues = p ? embeddedOptionEntries(p as EmbeddedRecord).map(item => item.value) : [];
  const genericLabel = p
    ? [genericAxes.color, genericAxes.size].filter(Boolean).join(' · ')
      || embeddedText(p.variantLabel ?? p.selectedVariantLabel ?? p.optionLabel)
      || namedOptionValues.join(' · ')
    : '';
  const skuNode = children.length > 1 && requestedVariants.length === 0 ? group : p;
  const sku = embeddedIdentifier(skuNode?.sku ?? skuNode?.gtin ?? skuNode?.ean).slice(0, 120) || undefined;
  const genericVariants: ProductVariant[] = genericLabel
    ? [{ id: sku, label: genericLabel, ...embeddedAvailability({availability: offer?.availability}), size: genericAxes.size || undefined, sizeLabel: genericAxes.sizeLabel, color: genericAxes.color || undefined }]
    : [];
  // The link's path names one colour of a group of every colour (ECCO): its own sizes are the options; the other colours
  // have their own pages (and two of them may share a colour name, "Schwarz", at different prices).
  const optionChildren = pageSizes.length && ownSizes === pageSizes ? pageSizes : allChildren;
  const groupVariants: ProductVariant[] = optionChildren.map((child: Record<string, unknown>) => {
    const childOffer = [child.offers].flat()[0] as Record<string, unknown> | undefined;
    const axes = embeddedVariantAxes(child);
    return {
      id: embeddedIdentifier(child.sku ?? child.skuId ?? child.gtin ?? child.ean).slice(0, 120) || undefined,
      sourceUrl:safeVariantSourceUrl(childOffer?.url??child.url,sourceUrl),
      productId:embeddedIdentifier(child.productID)||undefined,
      sellerId:embeddedIdentifier(embeddedObject(childOffer?.seller).identifier)||undefined,
      offerId:embeddedIdentifier(childOffer?.identifier)||undefined,
      options:embeddedOptionEntries(child),
      images:dedupeSafeImages(Array.isArray(child.image)?child.image:[child.image],sourceUrl),
      size: axes.size || undefined,
      sizeLabel: axes.sizeLabel,
      color: axes.color || undefined,
      label: [axes.color, axes.size].filter(Boolean).join(' · ') || embeddedOptionLabel(child),
      ...embeddedAvailability({availability: childOffer?.availability}),
      price: !missingRequestedVariant && currency && clean(offerQuote(childOffer).currency).toUpperCase() === currency
        ? number(offerQuote(childOffer).price) : undefined,
      image: safeImage(Array.isArray(child.image) ? child.image[0] : child.image, sourceUrl),
    };
  }).filter((item: ProductVariant) => item.label).slice(0, sourceHost === 'newbalance.com' ? 250 : 80);
  // Some stores repeat a parent SKU across sizes. Such IDs cannot identify a
  // selected combination: retain the existing exact-label verification path.
  const variantIdCounts = new Map<string, number>();
  for (const variant of groupVariants) if (variant.id) variantIdCounts.set(variant.id, (variantIdCounts.get(variant.id) ?? 0) + 1);
  for (const variant of groupVariants) if (variant.id && variantIdCounts.get(variant.id)! > 1) delete variant.id;
  // Macy's lists every colour and size as its own Offer of one Product (`itemOffered` names them): those offers are
  // the options. Sold-out sizes may come as bare offers without a name or price; they are left out. Used only when
  // nothing else supplied the options and every priced offer names its option.
  const listedOffers = Array.isArray(offers) && offers.length > 1 ? (offers as Record<string, unknown>[]).filter(item => item && typeof item === 'object') : [];
  const namedOffer = (item: Record<string, unknown>) => { const offered = embeddedObject(item.itemOffered); return Boolean(clean(offered.color) || clean(offered.size)); };
  const namedOffers = listedOffers.filter(namedOffer);
  const offerVariants: ProductVariant[] = !groupVariants.length && !genericVariants.length && currency && namedOffers.length
    && listedOffers.every(item => namedOffer(item) || item.price === undefined && /OutOfStock|SoldOut|Discontinued/i.test(clean(item.availability)))
    ? namedOffers.map(item => {
      const offered = embeddedObject(item.itemOffered), color = clean(offered.color), size = clean(offered.size);
      return {
        id: embeddedIdentifier(item.SKU ?? item.sku).slice(0, 120) || undefined,
        label: [color, size].filter(Boolean).join(' · '),
        color: color || undefined,
        size: size || undefined,
        sizeLabel: size ? 'Размер' : undefined,
        ...embeddedAvailability({availability: item.availability}),
        price: clean(item.priceCurrency).toUpperCase() === currency ? number(item.price) : undefined,
      };
    }).slice(0, 80) : [];
  const rawVariants = zara?.missingSelectedColor ? [] : zara?.variants?.length ? zara.variants : groupVariants.length ? groupVariants : genericVariants.length ? genericVariants : offerVariants;
  const gymsharkColor = /(^|\.)gymshark\.com$/i.test(new URL(sourceUrl).hostname)
    ? clean(html.match(/aria-current=["']true["'][^>]*aria-label=["'][^"']+\s+in\s+([^"']+)/i)?.[1])
    : '';
  const variants = gymsharkColor ? rawVariants.map(variant => variant.color ? variant : {...variant,color:gymsharkColor,label:[gymsharkColor,variant.size??variant.label].filter(Boolean).join(' · ')}) : rawVariants;
  const country = zara?.country ?? regionNames[String(loc).toUpperCase()] ?? inferStorefrontCountry(sourceUrl, currency);
  const warnings: string[] = [];
  if (missingRequestedVariant) warnings.push('Вариант из ссылки не найден или неоднозначен. Выберите и подтвердите размер или цвет вручную.');
  if (zara?.missingSelectedColor) warnings.push('Цвет из ссылки Zara не найден. Проверьте и подтвердите вариант вручную.');
  if (groupVariants.length) warnings.push('Размеры получены со страницы магазина. Наличие и цена выбранного размера требуют подтверждения.');
  if (price === undefined)
    warnings.push("Цена не найдена: укажите её со страницы выбранного варианта.");
  if (shipping === undefined)
    warnings.push("Доставка магазина не опубликована — указан изменяемый резерв $10; для заказа из магазина от $50 его не берём.");
  if (!gross && !net)
    warnings.push("Вес не опубликован. Предложим приблизительный вес по категории.");
  if (net && !gross)
    warnings.push("Магазин указал вес товара; вес коробки может не входить. Проверьте поле веса.");
  if (offerVariants.length && rawVariants === offerVariants)
    warnings.push("Цвета и размеры получены со страницы магазина. Цена и наличие выбранного варианта требуют подтверждения.");
  else if (Array.isArray(offers) && offers.length > 1)
    warnings.push("Найдено несколько предложений: показано первое. Проверьте вариант и цену.");
  if (offer?.["@type"] === "AggregateOffer" && aggregatePrice === undefined)
    warnings.push("Указан диапазон цен. Нужна цена конкретного варианта.");
  const extracted: Extracted = {
    variantScope: zara ? 'group' : groupIdentifiesListing && groupVariants.length ? 'group' : undefined,
    groupId: zara ? undefined : groupIdentifiesListing ? embeddedIdentifier(group?.productGroupID ?? group?.productID)||undefined : undefined,
    variantsComplete: false,
    sku: missingRequestedVariant ? undefined : sku,
    colorwayImages:zara?.colorwayImages,
    title,
    brand,
    category,
    ...optionalFields({categoryPath: breadcrumbPath(nodes), aspects: structuredAspects(p as Record<string, unknown> | undefined)}),
    declarationDescription: declarationFor(category, title ?? "", brand),
    image,
    images,
    price,
    currency,
    variants,
    selectedVariantColor: missingRequestedVariant ? undefined : zara?.selectedVariantColor ?? (metadataChild && matchesNode(metadataChild) ? genericAxes.color || undefined : undefined),
    shipping,
    shippingCurrency: clean(rate?.currency) || currency,
    shippingDestination:
      typeof destination === "string" ? destination : undefined,
    boxedWeight: gross ?? net,
    weightKind: gross ? "shipping" : net ? "net" : undefined,
    country,
    warnings,
    sourceUrl,
    method: zara ? "Zara product data" : p ? "JSON-LD" : "Open Graph",
  };
  return enrichMerchantOptions(html, sourceUrl, extractAsosProduct(html, sourceUrl, extracted) ?? extracted);
}
