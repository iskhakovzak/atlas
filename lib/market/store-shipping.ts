// A store's own delivery to the Atlas warehouse (owner, 15.12.2026, from the Pochtoy review: one rule for every store
// overcharged Zappos, Target, Gap and the rest). Each US store below has its own rule, read from its official shipping
// page on 15.12.2026 (the URL is next to it); a store not listed keeps the operator's rule (Pricing
// storeShippingFreeFromUsd, $7.99 below it). Left out on purpose: marketplaces whose sellers ship on their own terms
// (Amazon, Walmart), holiday offers (Patagonia, iHerb $25, Ralph Lauren, Joe's New Balance Outlet), rules the store's own
// pages contradict (Under Armour, Dickies, Converse) and rules that depend on the item (UGG).
// `member`: the rule needs a free account at the store (no paid programme, no store card); the operator buys signed in.
// Stores that share one bag (Gap, Old Navy, Banana Republic, Athleta; Carter's and OshKosh) are one store here: one
// order, one threshold, one parcel.

/**
 * One store's delivery to a US address: free from `freeFromUsd` (0: always free; null: never free), else `chargeUsd`.
 */
export type StoreShippingRule = { freeFromUsd: number | null; chargeUsd: number };
type ListedRule = StoreShippingRule & { member?: true; source: string };

/** A brand family that shares one checkout: every host in it is one store order and one parcel. */
const storeFamilies: { key: string; hosts: string[] }[] = [
  { key: 'gap.com', hosts: ['gap.com', 'oldnavy.com', 'bananarepublic.com', 'athleta.com'] },
  { key: 'gapfactory.com', hosts: ['gapfactory.com', 'bananarepublicfactory.com'] },
  { key: 'carters.com', hosts: ['carters.com', 'oshkosh.com'] },
];

/** The date the rules below were read on the stores' pages. */
export const storeShippingCheckedOn = '2026-12-15';

/** The US stores' own rules, by the store's domain (its subdomains included; the longest match wins). */
const usStoreRules: Record<string, ListedRule> = {
  'zappos.com': { freeFromUsd: 0, chargeUsd: 0, source: 'https://www.zappos.com/c/shipping-and-returns' },
  'lululemon.com': { freeFromUsd: 0, chargeUsd: 0, source: 'https://shop.lululemon.com/help/shipping-and-delivery' },
  'katespade.com': { freeFromUsd: 0, chargeUsd: 0, source: 'https://www.katespade.com/support/shipping-information' },
  'surprise.katespade.com': { freeFromUsd: 50, chargeUsd: 5, source: 'https://surprise.katespade.com/support/shipping-information' },
  'target.com': { freeFromUsd: 35, chargeUsd: 5.99, source: 'https://www.target.com/help/articles/delivery-options/ship-to-home' },
  'ulta.com': { freeFromUsd: 35, chargeUsd: 6.95, source: 'https://www.ulta.com/guestservices/all' },
  'macys.com': { freeFromUsd: 39, chargeUsd: 10.95, member: true, source: 'https://www.macys.com/customer-service/articles/shipping-options-times' },
  'crocs.com': { freeFromUsd: 44.99, chargeUsd: 8.99, source: 'https://www.crocs.com/customer-service/faqs' },
  'carters.com': { freeFromUsd: 50, chargeUsd: 7.5, source: 'https://www.carters.com/customerservice/order-and-delivery' },
  'gap.com': { freeFromUsd: 50, chargeUsd: 7.5, member: true, source: 'https://www.gap.com/customer-service/shipping-handling-information?cid=1192375' },
  'gapfactory.com': { freeFromUsd: 50, chargeUsd: 7.5, member: true, source: 'https://www.gapfactory.com/customerService/info.do?cid=1192799' },
  'hm.com': { freeFromUsd: 50, chargeUsd: 6.99, member: true, source: 'https://www2.hm.com/en_us/customer-service/delivery.html' },
  'mango.com': { freeFromUsd: 50, chargeUsd: 6.95, source: 'https://shop.mango.com/us/en/help/delivery/delivery-types' },
  'nike.com': { freeFromUsd: 50, chargeUsd: 5, member: true, source: 'https://www.nike.com/help/a/shipping-delivery' },
  'calvinklein.us': { freeFromUsd: 50, chargeUsd: 9.95, member: true, source: 'https://help.calvinklein.us/s/topic/0TO3t000001E1dkGAC/shipping' },
  'victoriassecret.com': { freeFromUsd: 50, chargeUsd: 8, member: true, source: 'https://customercare.victoriassecret.com/s/article/1556' },
  'puma.com': { freeFromUsd: 50, chargeUsd: 8, member: true, source: 'https://help.us.puma.com/hc/en-us/articles/38820770179099-Shipping-Delivery' },
  'vans.com': { freeFromUsd: 50, chargeUsd: 5, member: true, source: 'https://www.vans.com/en-us/help/faq' },
  'levi.com': { freeFromUsd: 75, chargeUsd: 7.95, member: true, source: 'https://help.levi.com/hc/en-us/articles/360024926952-How-much-does-shipping-cost' },
  'timberland.com': { freeFromUsd: 75, chargeUsd: 5, member: true, source: 'https://www.timberland.com/en-us/customer-care/shipping-and-delivery' },
  'coach.com': { freeFromUsd: 75, chargeUsd: 10, source: 'https://www.coach.com/support/shipping-details' },
  'coachoutlet.com': { freeFromUsd: 75, chargeUsd: 10, source: 'https://www.coachoutlet.com/support/shipping-details' },
  'nordstromrack.com': { freeFromUsd: 89, chargeUsd: 9.95, source: 'https://www.nordstromrack.com/customer-service/ship-return-policy' },
  'uniqlo.com': { freeFromUsd: 99, chargeUsd: 7.99, source: 'https://faq-us.uniqlo.com/articles/en_US/FAQ/Which-shipping-options-do-you-offer-and-how-much-do-they-cost/' },
  'rei.com': { freeFromUsd: 100, chargeUsd: 7.99, source: 'https://www.rei.com/help?a=U.S.-Shipping-Rates---id--YPSouXrcRQCQIVzO0y4Jbw' },
  '6pm.com': { freeFromUsd: 100, chargeUsd: 3.95, source: 'https://www.6pm.com/shipping-and-delivery-questions' },
  'jomashop.com': { freeFromUsd: 100, chargeUsd: 5.99, source: 'https://help.jomashop.com/hc/en-us/articles/11923107626907-Shipping-Options-Policies' },
  'adidas.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://www.adidas.com/us/help/us-ordering/how-to-choose-different-shipping-methods' },
  'newbalance.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://www.newbalance.com/customer-service-shipping.html' },
  'sephora.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://www.sephora.com/beauty/shipping-information' },
  'michaelkors.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://www.michaelkors.com/info/shipping-terms.html' },
  'columbia.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://help.columbia.com/s/article/COL-US-What-are-your-US-shipping-time-frames-and-prices' },
  'thenorthface.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://www.thenorthface.com/en-us/policies/shipping-terms' },
  'skechers.com': { freeFromUsd: 0, chargeUsd: 0, member: true, source: 'https://customercare.skechers.com/HelpCenter/s/article/How-much-does-shipping-cost' },
  'zara.com': { freeFromUsd: null, chargeUsd: 4.95, source: 'https://www.zara.com/us/en/help-center/DeliveryMethods' },
};

const usCountry = 'США';

/** The store's host without "www." (or "www2."), lower case; null for a missing or broken link. */
export function storeHostOf(sourceUrl: string | undefined | null) {
  if (!sourceUrl) return null;
  try {
    return new URL(sourceUrl).hostname.toLowerCase().replace(/^www\d?\./, '');
  } catch {
    return null;
  }
}

const within = (host: string, domain: string) => host === domain || host.endsWith('.' + domain);

/** The host a store order is grouped by: the family's key for brands that share one checkout, else the host. */
export function storeFamilyHost(host: string) {
  const family = storeFamilies.find((entry) => entry.hosts.some((member) => within(host, member)));
  return family?.key ?? host;
}

/** The listed domain a host belongs to (the longest match: surprise.katespade.com before katespade.com). */
function listedDomain(host: string) {
  return Object.keys(usStoreRules).filter((key) => within(host, key)).sort((a, b) => b.length - a.length)[0];
}

/** The store's own rule for delivery to the US warehouse, or undefined when Atlas applies its general rule. */
export function storeShippingRuleFor(store: { sourceUrl?: string | null; country?: string | null } | undefined): StoreShippingRule | undefined {
  if (!store || (store.country || usCountry) !== usCountry) return undefined;
  const host = storeHostOf(store.sourceUrl);
  if (!host) return undefined;
  const domain = listedDomain(host) ?? listedDomain(storeFamilyHost(host));
  if (!domain) return undefined;
  const { freeFromUsd, chargeUsd } = usStoreRules[domain];
  return { freeFromUsd, chargeUsd };
}

/** The listed stores whose rule needs the operator signed in to a free account there (for the operator's notes). */
export const memberAccountDomains = () => Object.entries(usStoreRules).filter(([, rule]) => rule.member).map(([domain]) => domain);
/** Every listed store with its rule and the page it was read on. */
export const storeShippingRules = () => Object.entries(usStoreRules).map(([domain, rule]) => ({ domain, ...rule }));
