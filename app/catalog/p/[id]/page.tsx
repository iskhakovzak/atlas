import Marketplace from '../../../marketplace';
import { ConsentGhost } from '../../../consent-ghost';
import { ProductOrder } from '../../../global-link-order';
import { JsonLd } from '../../../json-ld';
import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { pageLocale } from '../../../page-locale';
import { productMetadata } from '../../../route-metadata';
import { publicCatalogProduct } from '@/lib/market/initial-data';
import { singleCatalogColorLabel } from '@/lib/market/catalog-facets';
import { dealQuote } from '@/lib/market/deals';
import { formatSum } from '@/lib/market/format';
import { supportedLocale } from '@/lib/market/i18n';
import { productLd } from '@/lib/seo/structured-data';
import { displayBrand, productTitle } from '@/lib/market/product-name';
import { brandForHost } from '@/lib/market/store-brands';
import { productPath } from '@/lib/seo/routes';
// Rules split out of the layout CSS for the routes that use them, as /order-by-link imports them: the product page is the
// same component (tests/css-split.test.mjs).
import '../../../styles/stores-pages.css';
import '../../../styles/link-pages.css';
import '../../../styles/catalog-cards.css';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const decodedId = (raw: string) => { try { return decodeURIComponent(raw); } catch { return raw; } };
/** One catalog read per request: the title (generateMetadata) and the page ask for the same card. */
const findProduct = cache((id: string) => publicCatalogProduct(id));
/** The brand as the card and the page write it ("Kylie Cosmetics", not the slug "kylie-cosmetics"; no marketplace as the maker). */
const shownBrand = (product: { brand?: string; sourceUrl?: string }) => {
  let host = '';
  try { host = product.sourceUrl ? new URL(product.sourceUrl).hostname.replace(/^www\./, '') : ''; } catch { /* no store address */ }
  const store = brandForHost(host);
  return displayBrand(product.brand, store?.name ?? host, store?.focus === 'marketplace' ? store.name : undefined) || undefined;
};
/** Search metadata uses a total only while the catalog has a confirmed source price. */
const catalogSum = ({product, pricing}: NonNullable<Awaited<ReturnType<typeof publicCatalogProduct>>>) =>
  product.priceNeedsConfirmation ? undefined : dealQuote(product, pricing, [product]).costs?.total;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ id }, { lang }, locale] = await Promise.all([params, searchParams, pageLocale()]);
  const found = await findProduct(decodedId(id));
  if (!found) return { title: '404', robots: { index: false, follow: false } };
  const requested = supportedLocale(typeof lang === 'string' ? lang : undefined) ?? locale;
  const sum = catalogSum(found);
  const color = singleCatalogColorLabel(found.product.facets, requested);
  return productMetadata({ ...found.product, brand: shownBrand(found.product), color }, sum ? formatSum(sum, requested) : undefined, typeof lang === 'string' ? lang : undefined, locale);
}

/**
 * A catalog product on its own address (redesign stage 5, 1 November 2026): the same product page the catalog opens as
 * a sheet, rendered on the server with its real heading and sum, Product JSON-LD, and 404 for an id the catalog does
 * not publish. Colours, sizes and the add button work here as in the sheet; the server checks the store on add.
 */
export default async function Page({ params, searchParams }: Props) {
  const [{ id }, { lang }, locale] = await Promise.all([params, searchParams, pageLocale()]);
  const found = await findProduct(decodedId(id));
  if (!found) notFound();
  const { product } = found;
  // The JSON-LD link uses the same canonical language URL as the page metadata.
  const requested = supportedLocale(typeof lang === 'string' ? lang : undefined) ?? undefined;
  const images = [product.image, ...(product.sourceImages ?? [])].filter((image): image is string => Boolean(image?.startsWith('https://')));
  const data = productLd({
    id: product.id, name: product.name, brand: shownBrand(product), description: product.description,
    category: product.category, color: singleCatalogColorLabel(product.facets, requested ?? locale),
    images, totalSoum: catalogSum(found),
  }, requested);
  return <Marketplace view="products" crumb={productTitle(product.name, product.brand)} crumbPath={productPath(product.id)} consentGhost={<ConsentGhost/>}>
    <JsonLd data={data} />
    <ProductOrder mode="catalog" product={product} />
  </Marketplace>;
}
