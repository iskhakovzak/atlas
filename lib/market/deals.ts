import { cartDeliverySpeed, defaultCartServiceIds, defaultDeliverySpeed, price, orderBill, pricingForCountry, sellerShippingUsd, storeOrderShippingUsd, valueServiceFees, type CartItem, type DeliverySpeed, type Pricing, type Product } from './domain.ts';
import { toUsd } from './world.ts';
import { bundledMerchantFinds,type MerchantFind } from './catalog.ts';
import { variantSummaryOf } from './catalog-summary.ts';
export type DealFilters = {
  search: string; category: string; country: string; maxTotal: number;
  sort: 'discount' | 'total-asc' | 'total-desc';
};
export const defaultDealFilters: DealFilters = { search: '', category: '', country: '', maxTotal: 0, sort: 'discount' };

export function hasActiveDealFilters(filters: DealFilters, collectionId = '') {
  return Boolean(
    collectionId || filters.search.trim() || filters.category || filters.country || filters.maxTotal ||
    filters.sort !== defaultDealFilters.sort,
  );
}

/**
 * The storefront quotes the delivery a new cart starts with, so the card's sum is the cart's (owner, 29.11.2026:
 * express by default; from 30.10 to 29.11 it was the cheapest, standard), unless the customer's cart already ships at
 * another speed. The duty is not in it (it depends on the recipient's month); the guarantee every new parcel starts with
 * is (catalogCosts, 8.12.2026).
 */
export const catalogDeliverySpeed: DeliverySpeed = defaultDeliverySpeed;
export function catalogQuoteSpeed(cart: Pick<CartItem, 'deliverySpeed'>[]): DeliverySpeed {
  return cartDeliverySpeed(cart);
}

/** The lowest price of an option the store still sells, in USD; the product price when no option says less. */
export function cheapestUsd(product: Product, pricing: Pricing) {
  const currency = product.sourceCurrency ?? 'USD';
  // A catalog list product brings the lowest such price instead of its options (lib/market/catalog-summary.ts).
  const summary = variantSummaryOf(product);
  const prices = summary
    ? (summary.lowestPrice !== undefined ? [summary.lowestPrice] : [])
    : (product.sourceVariants ?? [])
      .filter((variant) => variant.available && variant.availabilityKnown !== false && variant.quantity !== 0 && variant.price !== undefined && variant.price > 0)
      .map((variant) => variant.price!);
  const options = prices
    .map((value) => currency === 'USD' ? value : pricing.rates[currency] ? toUsd(value, currency, pricing.rates) : undefined)
    .filter((usd): usd is number => usd !== undefined && Number.isFinite(usd));
  const lowest = options.length ? Math.min(...options) : undefined;
  return lowest !== undefined && lowest < product.usd ? Math.round(lowest * 100) / 100 : product.usd;
}

/**
 * One piece as a new cart prices it (8.12.2026, audit: the card used the base tariff and left the guarantee out, so it
 * showed less than the cart): the dispatch country's tariff, the store's delivery (a marketplace seller's own, else the
 * flat rule), the safe-arrival guarantee a new parcel starts with (at least its minimum), and VAT on the whole.
 */
export function catalogCosts(product: Product, usd: number, pricing: Pricing, speed: DeliverySpeed) {
  const storeUsd = product.sourceUrl ? sellerShippingUsd(product) ?? storeOrderShippingUsd(usd, pricing, product) : 0;
  const net = price(usd, product.weight, 1, storeUsd, pricingForCountry(pricing, product.country), speed);
  const line = { id: 'catalog-card', product: { ...product, usd }, quantity: 1, requestedServiceIds: defaultCartServiceIds(pricing), quote: { ...net, fx: pricing.fx } };
  const guarantee = (valueServiceFees([line], pricing).get(line.id) ?? []).reduce((sum, fee) => sum + fee.amount, 0);
  return { ...net, guarantee, ...orderBill(net.total + guarantee) };
}

export function dealQuote(product: Product, pricing: Pricing,records:MerchantFind[]=bundledMerchantFinds,speed:DeliverySpeed=catalogDeliverySpeed) {
  const estimateUsd=product.priceNeedsConfirmation
    ?product.sourcePrice!==undefined&&product.sourceCurrency&&pricing.rates[product.sourceCurrency]
      ?toUsd(product.sourcePrice,product.sourceCurrency,pricing.rates)
      :undefined
    :cheapestUsd(product, pricing);
  const costs = estimateUsd === undefined ? null : catalogCosts(product, estimateUsd, pricing, speed);
  // Compare only the exact sourced listing; no invented price history or ID-only match.
  const referenceUsd = records.find(item=>item.id===product.id&&item.sourceUrl===product.sourceUrl&&item.usd===product.usd)?.referenceUsd;
  // A dated snapshot keeps its discount when its recorded price is in USD, the currency of the reference (owner,
  // 12 October 2026: the sale and its percent matter); the card shows the date beside the price.
  const nowUsd = product.priceNeedsConfirmation ? (product.sourceCurrency === 'USD' ? product.sourcePrice : undefined) : product.usd;
  const savingsUsd = nowUsd !== undefined && referenceUsd && referenceUsd > nowUsd ? referenceUsd - nowUsd : 0;
  const discount = referenceUsd && savingsUsd > 0 ? Math.round(savingsUsd / referenceUsd * 100) : 0;
  return { product, costs, referenceUsd:nowUsd===undefined?undefined:referenceUsd, savingsUsd, discount };
}

export function filterDeals(products: Product[], pricing: Pricing, filters: DealFilters,records:MerchantFind[]=bundledMerchantFinds) {
  const search = filters.search.trim().toLocaleLowerCase();
  return products.map(product => dealQuote(product, pricing,records)).filter(({ product, costs }) =>
    (!filters.category || product.category === filters.category) &&
    (!filters.country || product.country === filters.country) &&
    (!filters.maxTotal || Boolean(costs && costs.total <= filters.maxTotal)) &&
    (!search || [product.name, product.brand, product.category, product.country].join(' ').toLocaleLowerCase().includes(search)),
  ).sort((a, b) => {
    if(!a.costs&&b.costs)return 1;if(a.costs&&!b.costs)return -1;
    return filters.sort === 'total-asc' ? (a.costs?.total??0) - (b.costs?.total??0) : filters.sort === 'total-desc' ? (b.costs?.total??0) - (a.costs?.total??0) : b.discount - a.discount || (a.costs?.total??0) - (b.costs?.total??0);
  });
}
