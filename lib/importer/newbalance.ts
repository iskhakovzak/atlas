import {dedupeSafeImages, type Extracted, type ProductColorwayGallery, type ProductVariant} from './extract.ts';
import {isConfirmedVariantAvailable} from './variant-normalization.ts';

export function isNewBalanceHost(host: string) {
  return host === 'www.newbalance.com' || host === 'newbalance.com';
}

const skuParts = /^([a-z0-9]{4,20})-([a-z0-9]{1,4})-(\d{1,3})$/i;
const productPath = /^(\/pd\/[^/]+\/)([a-z\d_-]+)\.html$/i;

/** Read the model link published on a size page. Keep the same storefront and product slug. */
export function newBalanceModelUrl(html: string, page: URL) {
  const source = page.pathname.match(productPath);
  if (!isNewBalanceHost(page.hostname) || !source || !skuParts.test(source[2])) return;
  const link = html.match(/<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/i)?.[0];
  const href = link?.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
  if (!href) return;
  try {
    const target = new URL(href, page);
    const candidate = target.pathname.match(productPath);
    if (target.protocol === 'https:' && !target.username && !target.password && !target.port && target.origin === page.origin &&
        !target.search && candidate?.[1] === source[1] && !skuParts.test(candidate[2]) && target.pathname !== page.pathname) return target;
  } catch { /* An invalid canonical link cannot supply stock. */ }
}

export function completeNewBalanceProduct(product: Extracted, model?: Extracted): Extracted {
  const sku = new URL(product.sourceUrl).pathname.match(productPath)?.[2];
  const exactSku = sku && skuParts.test(sku) ? sku : undefined;
  const matchingSku = (option: {id?: string}) => Boolean(exactSku && option.id?.toUpperCase() === exactSku.toUpperCase());
  const modelOption = model?.variantScope === 'group' ? model.variants?.find(matchingSku) : undefined;
  const group = modelOption && model ? model : product;
  const selected = modelOption || product.variants?.find(matchingSku);
  const available = group.variants?.filter(isConfirmedVariantAvailable) ?? [];
  if (!available.length && group.variantScope !== 'group') return product;
  // The store can call distinct style codes BLACK. Keep each style selectable with its own stock and photo.
  const styles = new Map<string, Set<string>>();
  for (const option of group.variants ?? []) {
    const style = option.id?.match(skuParts)?.[1];
    if (!style || !option.color) continue;
    const group = styles.get(option.color) ?? new Set<string>();
    group.add(style);
    styles.set(option.color, group);
  }
  const decorate = (option: ProductVariant) => {
    const parts = option.id?.match(skuParts);
    if (!parts) return option;
    const [, colorId, width] = parts;
    const color = option.color && (styles.get(option.color)?.size ?? 0) > 1
      ? option.color + ' (' + colorId + ')' : option.color;
    const options = (option.options ?? []).filter(value => !/^(?:width|colou?r)$/i.test(value.name));
    return {...option, color, colorId, label: [color, option.size, width].filter(Boolean).join(' · '),
      options: [...options, {name: 'Width', value: width}]};
  };
  const variants = available.map(decorate);
  const selectedOption = selected ? decorate(selected) : variants[0];
  const color = selectedOption?.color;
  const galleries = new Map<string, ProductColorwayGallery>();
  for (const option of variants) {
    if (!option.color) continue;
    const key = option.colorId ?? option.color;
    const prior = galleries.get(key);
    const images = dedupeSafeImages([...(prior?.images ?? []), option.image, ...(option.images ?? [])], product.sourceUrl);
    if (images.length) galleries.set(key, {color: option.color, colorId: option.colorId, images});
  }
  const selectedImages = dedupeSafeImages([
    ...(selected ? [product.image, ...(product.images ?? [])] : []),
    selectedOption?.image, ...(selectedOption?.images ?? []),
    ...(color ? galleries.get(selectedOption?.colorId ?? color)?.images ?? [] : []),
  ], product.sourceUrl);
  const images = selectedImages.length ? selectedImages : dedupeSafeImages([product.image, ...(product.images ?? [])], product.sourceUrl);
  const currency = product.currency ?? group.currency;
  return {
    ...product,
    currency,
    groupId: group.groupId,
    variantScope: group.variantScope,
    selectedVariantColor: color ?? product.selectedVariantColor,
    selectedVariantId: selected && isConfirmedVariantAvailable(selected) ? selected.id : undefined,
    price: (product.currency === currency ? product.price : undefined) ?? selected?.price,
    image: images[0],
    images,
    colorwayImages: [...galleries.values()],
    variants: variants.map(option => group.currency === currency ? option : {...option, price: undefined}),
    method: group.variantScope === 'group' ? 'New Balance product group' : product.method,
  };
}
