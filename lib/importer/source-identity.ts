import {isEbayStoreHost, isSupportedStoreHost, storeFamilyRoot} from './stores.ts';
import {storefrontRegion} from './storefront-region.ts';

/**
 * Query keys that only say where a click came from (ads, mail, social, store search). They never pick a product,
 * colour, size or seller, so dropping them keeps the same page. Product keys (variant, th, psc, v1, dwvar_*, skuId,
 * sku, color, size, pid, …) and affiliate keys (campid, mkcid, tag, …) are not in the list and stay.
 */
export const trackingParam = /^(utm_.+|gclid|gbraid|wbraid|fbclid|msclkid|dclid|igshid|ttclid|twclid|_gl|mc_cid|mc_eid|ref|ref_|_pos|_sid|_ss|_psq|_kx|srsltid|cmpid|icid|ranMID|ranEAID|ranSiteID|pd_rd_.+|pf_rd_.+)$/i;
/** Amazon's search-context keys: which query and result position led to the page, never which product. */
const amazonSearchParam = /^(qid|sr|crid|sprefix|keywords|dib|dib_tag|content-id|social_share|starsLeft|smid_ref)$/i;

/**
 * One spelling per store page: HTTPS as given, lowercase host, no fragment, no tracking keys, the remaining keys
 * sorted. Used as the import cache key and as the URL the importer fetches; throws on anything that is not a URL.
 */
export function canonicalProductUrl(value: string) {
  const url = new URL(value.trim());
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  url.hash = '';
  const amazon = /(^|\.)amazon\./.test(url.hostname);
  const macys = macysProductId(url) !== undefined;
  // Raw pairs, not URLSearchParams: re-serialising would re-encode values (eBay's hash=item1dd4:g:abc) and change the URL.
  const name = (pair: string) => { const raw = pair.split('=')[0].replace(/\+/g, ' '); try { return decodeURIComponent(raw); } catch { return raw; } };
  const pairs = url.search.slice(1).split('&').filter(pair => {
    if (!pair) return false;
    const key = name(pair);
    // Macy's tdp describes the recommendation/navigation that led to the PDP. ID still selects the item.
    return !(trackingParam.test(key) || amazon && amazonSearchParam.test(key) || macys && /^tdp$/i.test(key));
  });
  url.search = pairs.map((pair, index) => ({pair, index, key: name(pair)}))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index).map(item => item.pair).join('&');
  return url.href;
}

/** Fixed merchant URL forms; tracking values and category names are never IDs. */
export function sourceProductIds(value: string): Set<string> {
  const url = new URL(value), host = url.hostname.replace(/^www2?\./, '').toLowerCase();
  const path = url.pathname;
  const patterns: Record<string, RegExp> = {
    'amazon.com': /\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i,
    'walmart.com': /\/ip\/(?:[^/]+\/)?(\d+)(?:\/|$)/i,
    'target.com': /\/A-(\d+)(?:\/|$)/i,
    'hm.com': /productpage\.(\d+)\.html$/i,
    'uniqlo.com': /\/products\/(E\d+)(?:-|\/|$)/i,
    'thenorthface.com': /-(NF[A-Z0-9]+)\/?$/i,
    'vans.com': /-(VN[A-Z0-9]+)\/?$/i,
    'carters.com': /\/(V_[A-Z0-9]+)\/?$/i,
    'bershka.com': /c\d+p(\d+)\.html$/i,
    'pullandbear.com': /-l(\d+)\.html$/i,
    'sephora.com': /-(P\d+)\/?$/i,
    'sephora.es': /-(P\d+)\.html$/i,
    'zalando.de': /-([A-Z0-9]+-[A-Z0-9]+)\.html$/i,
    'zalando.es': /-([A-Z0-9]+-[A-Z0-9]+)\.html$/i,
    'zalando.fr': /-([A-Z0-9]+-[A-Z0-9]+)\.html$/i,
    'zalando.it': /-([A-Z0-9]+-[A-Z0-9]+)\.html$/i,
  };
  const ids = new Set<string>();
  const add = (id?: string | null) => { if (id && id.length >= 3) ids.add(id.toLowerCase()); };
  add(path.match(patterns[host] ?? /$^/)?.[1]);
  // Every Zalando country storefront (zalando.nl, zalando.pl…) names the article the same way.
  if (/^zalando\.[a-z.]+$/.test(host) && !patterns[host]) add(path.match(/-([A-Z0-9]+-[A-Z0-9]+)\.html$/i)?.[1]);
  if (host === 'casio.com') add(casioUkWatchModel(url));
  if (host === 'macys.com') add(macysProductId(url));
  if (host === 'shop.mango.com' || host === 'mango.com') {
    add(path.match(/_(\d+)\/?$/)?.[1] ?? path.match(/\/(\d{8})(?:\/|$)/)?.[1]);
  }
  if (host === 'bestbuy.com') add(url.searchParams.get('skuId'));
  if (host === 'gap.com' && /\/browse\/product\.do$/i.test(path)) add(url.searchParams.get('pid'));
  // Legacy storefronts and explicit synthetic contracts have a terminal ID.
  // Split composite terminal article names, but never every path/query word.
  const terminal = path.split('/').filter(Boolean).at(-1)?.replace(/\.(?:html|p)$/i, '');
  if (terminal && (/\d/.test(terminal) || /^[A-Z0-9_-]+$/.test(terminal))) add(terminal);
  return ids;
}

/** Exact product route on Casio's British watch storefront. */
export function casioUkWatchModel(url: URL) {
  if (url.hostname !== 'www.casio.com' && url.hostname !== 'casio.com') return undefined;
  return url.pathname.match(/^\/uk\/watches\/[a-z0-9-]+\/product\.([a-z0-9-]{1,64})\/?$/i)?.[1].toUpperCase();
}

/** Macy's item ID is separate from the marketing slug and recommendation context. */
export function macysProductId(url: URL) {
  if (url.hostname !== 'www.macys.com' && url.hostname !== 'macys.com') return undefined;
  if (!/^\/shop\/product\/[^/]+\/?$/i.test(url.pathname)) return undefined;
  const ids = [...url.searchParams.getAll('ID'), ...url.searchParams.getAll('id')];
  return ids.length === 1 && /^\d{5,}$/.test(ids[0]) ? ids[0] : undefined;
}

/** Never silently import a different merchant or regional storefront. */
export function sameMerchantRedirect(source: URL, target: URL) {
  const root = (url: URL) => {
    const host = url.hostname.toLowerCase().replace(/^www2?\./, '');
    if (host === 'northface.com') return 'thenorthface.com';
    if (host === 'satechi.net') return 'satechi.com';
    if (host === 'us.puma.com') return 'puma.com';
    if (host === 'usa.tommy.com') return 'tommy.com';
    if (host === 'en.zalando.de') return 'zalando.de';
    // Country subdomains of one brand (de.tommy.com, gb.ecco.com, eu.puma.com): the brand; the region check below applies.
    if (storeFamilyRoot(host) !== host) return storeFamilyRoot(host);
    // US storefront subdomains (lib/importer/stores.ts localizedHosts) belong to the brand's root.
    const subdomain = host.match(/^(?:en|us|usa|store|shop|electronics|www\.usa)\.((?:aboutyou\.de|burberry\.com|google\.com|lululemon\.com|louisvuitton\.com|nothing\.tech|pandora\.net|philips\.com|sony\.com))$/)?.[1];
    if (subdomain) return subdomain;
    if (['shop.mango.com', 'shop.hm.com', 'shop.uniqlo.com', 'shop.nike.com', 'shop.adidas.com'].includes(host)) return host.slice(5);
    return host;
  };
  if (source.hostname === 'ebay.us' && isEbayStoreHost(target.hostname)) return true;
  if (root(source) !== root(target)) return false;
  const casioModel = casioUkWatchModel(source);
  if (casioModel && casioModel !== casioUkWatchModel(target)) return false;
  const macysId = macysProductId(source);
  if (macysId && macysId !== macysProductId(target)) return false;
  // The storefront country from the domain, a country subdomain or the path (lib/importer/storefront-region.ts):
  // de.tommy.com → uk.tommy.com, /de_de/ → /en_gb/ or us.puma.com → eu.puma.com/de/de is another storefront, never followed.
  const region = (url: URL) => storefrontRegion(url)?.code;
  return !region(source) || !region(target) || region(source) === region(target);
}

// Approved stores can prefix a route with a region or a region and language (for example /us/en).
const storefrontLocale = /^\/(?:[a-z]{2}[-_][a-z]{2}|ae|at|au|be|br|ca|ch|cn|cz|de|dk|en|es|eu|fi|fr|gb|hk|in|it|jp|kr|mx|nl|no|pl|pt|qa|ro|sa|se|sg|tr|uk|us)(?:\/(?:[a-z]{2}[-_][a-z]{2}|ar|de|en|es|fr|it|ja|ko|nl|pl|pt|tr|zh))?(?=\/|$)/;
const homepageParam = /^(?:country|lang|language|locale|region|intl|tag|campid|mkcid|mkevt|gclsrc|cm_mmc\d*)$/i;

// These are storefront routes, independent of the product formats used for catalog discovery below.
const nonProductRoutes = new Map<string, RegExp>([
  ['adidas.com', /^\/go\/scan(?:\/|$)/],
  ['nike.com', /^\/w(?:\/|$)/],
  ['walmart.com', /^\/browse(?:\/|$)/],
  ['target.com', /^\/(?:c(?:\/|$)|s$)/],
  ['zara.com', /-l\d+\.html$/],
  ['hm.com', /^\/index\.html$/],
  ['gap.com', /^\/browse\/(?:category|search)\.do$/],
  ['bestbuy.com', /^\/site\/searchpage\.jsp$/],
]);

/** Recognize landing pages from their own routes. Product selectors in the query may make a root URL a product link. */
export function isKnownNonProductImportUrl(url: URL) {
  const host = url.hostname.replace(/^(?:www2?|shop)\./, '');
  const supported = isSupportedStoreHost(url.hostname) && host !== 'ebay.us';
  const pathname = url.pathname.toLowerCase().replace(/\/+$/, '');
  const path = supported ? pathname.replace(storefrontLocale, '') : pathname;
  if (!path) return [...url.searchParams.keys()].every(key => trackingParam.test(key) || homepageParam.test(key));
  if (!supported) return false;
  if (host === 'casio.com' && /^\/uk\/watches(?:\/|$)/.test(pathname)) return !casioUkWatchModel(url);

  if (/^\/(?:search(?:-results(?:\.html)?)?|collections(?:\/[^/]+)?)$/.test(path)) return true;
  if (isEbayStoreHost(host)) return /^\/(?:sch|str|b|deals)(?:\/|$)/.test(path);
  if (host.startsWith('amazon.')) return /^\/(?:s|b|stores|gp\/search)(?:\/|$)|^\/gp\/browse\.html$/.test(path);
  const family = host.endsWith('.gap.com') ? 'gap.com' : host;
  return nonProductRoutes.get(family)?.test(path) ?? false;
}

export class ProductPageRequiredError extends Error {
  constructor() {
    super('Для импорта нужна прямая ссылка на карточку товара.');
    this.name = 'ProductPageRequiredError';
  }
}

/** Product discovery for operator collections; do not enqueue category pages. */
export function isMerchantProductUrl(url: URL) {
  const host = url.hostname.replace(/^www2?\./, '').replace(/^shop\./, ''), path = url.pathname;
  if (isEbayStoreHost(host)) return /\/itm\/(?:[^/]+\/)?\d{5,}\/?$/i.test(path);
  if (/^amazon\./.test(host)) return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}(?:\/|$)/i.test(path);
  if (host === 'walmart.com') return /\/ip\/(?:[^/]+\/)?\d{5,}\/?$/.test(path);
  if (host === 'target.com') return /\/p\/.*\/A-\d+\/?$/.test(path);
  if (host === 'bestbuy.com') return /\.p$/i.test(path) && /^\d{5,}$/.test(url.searchParams.get('skuId') ?? path.match(/\/(\d+)\.p$/)?.[1] ?? '');
  if (host === 'gap.com') return /\/browse\/product\.do$/i.test(path) && /^\d{5,}$/.test(url.searchParams.get('pid') ?? '');
  if (host === 'zara.com') return /-p\d+\.html$/i.test(path);
  if (host === 'casio.com') return Boolean(casioUkWatchModel(url));
  if (host === 'hm.com') return /productpage\.\d+\.html$/i.test(path);
  if (host === 'uniqlo.com') return /\/products\/E\d+-\d+\//i.test(path);
  if (host === 'mango.com') return /\/p\//.test(path) && /(?:_\d{8}|\/\d{8}(?:\/\d+)*)\/?$/.test(path);
  if (host === 'bershka.com') return /c\d+p\d+\.html$/i.test(path);
  if (host === 'pullandbear.com') return /-l\d+\.html$/i.test(path);
  if (host === 'carters.com') return /\/p\/.*\/V_[A-Z0-9]+\/?$/i.test(path);
  if (host === 'ralphlauren.com') return /\/[A-Z0-9_-]*\d[A-Z0-9_-]*\.html$/i.test(path);
  if (host === 'usa.tommy.com') return /\/[A-Z0-9_-]*\d[A-Z0-9_-]*\.html$/i.test(path);
  if (host === 'thenorthface.com') return /\/p\/.*-NF[A-Z0-9]+\/?$/i.test(path);
  if (host === 'us.puma.com') return /\/pd\/.*\/\d{5,}\/?$/.test(path);
  if (host === 'nike.com') return /\/t\/[^/]+\/[A-Z0-9-]*\d[A-Z0-9-]*\/?$/i.test(path);
  if (host === 'adidas.com') return /\/[A-Z0-9_-]*\d[A-Z0-9_-]*\.html$/i.test(path);
  if (host === 'converse.com') return /\/shop\/p\/[^/]+\/[A-Z0-9_-]+\.html$/i.test(path);
  if (host === 'newbalance.com') return /\/pd\/[^/]+\/[A-Z0-9_-]+\.html$/i.test(path);
  if (host === 'skechers.com') return /\/[A-Z0-9_-]*\d[A-Z0-9_-]{4,}\.html$/i.test(path);
  if (host === 'crocs.com') return /\/p\/[^/]+\/\d{5,}\.html$/i.test(path);
  if (host === 'columbia.com') return /-[0-9]{5,}(?:_[A-Z0-9]+)?\.html$/i.test(path);
  if (host === 'underarmour.com') return /\/p\/[^/]+\/\d{5,}\.html$/i.test(path);
  if (host === 'sephora.com') return /\/product\/[^/]+-P\d+\/?$/i.test(path);
  if (host === 'ulta.com') return /\/p\/[^/]+-(?:pimprod|xlsImpprod)\d+\/?$/i.test(path);
  if (host === 'levi.com') return /\/p\/[A-Z0-9]{5,}\/?$/i.test(path);
  if (host === 'victoriassecret.com') return /\/(?:[^/]*-catalog|product)\/\d+\/?$/i.test(path);
  if (host === 'vans.com') return /(?:\/p\/|\/p[a-z0-9_-]*\/|\/.*-VN[A-Z0-9]+\/?$)/i.test(path);
  if (/^zalando\./.test(host)) return /-[A-Z0-9]+-[A-Z0-9]+\.html$/i.test(path);
  // The existing explicit-store boundary still applies to every discovered URL.
  return /(?:\/products\/[^/]+|\/p\/[^/]+|\/t\/[^/]+|\/itm\/\d+|\/dp\/[A-Z0-9]+|\.html)$/i.test(path);
}

/** The North Face changes category/slug while retaining the same exact article. */
export function sameNorthFaceArticle(candidateValue: unknown, sourceValue: string): boolean {
  if (typeof candidateValue !== 'string') return false;
  try {
    const source = new URL(sourceValue), candidate = new URL(candidateValue, source);
    if (candidate.protocol !== 'https:' || candidate.username || candidate.password || candidate.port) return false;
    if (source.hostname.replace(/^www\./, '') !== 'thenorthface.com' || candidate.hostname.replace(/^www\./, '') !== 'thenorthface.com') return false;
    const locale = (url: URL) => url.pathname.match(/^\/(en-[a-z]{2})\/p\//i)?.[1].toLowerCase();
    if (!locale(source) || locale(source) !== locale(candidate)) return false;
    const article = (url: URL) => url.pathname.match(/-(NF[A-Z0-9]+)\/?$/i)?.[1].toLowerCase();
    if (!article(source) || article(source) !== article(candidate)) return false;
    for (const url of [candidate, source]) {
      for (const key of [...url.searchParams.keys()]) if (/^(utm_.+|gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
      url.searchParams.sort();
    }
    return source.search === candidate.search;
  } catch { return false; }
}
