import {validateManualSourceUrl} from './fetch.ts';
import {isEbayStoreHost, isSupportedStoreHost} from './stores.ts';

/** Store short links shared from apps and messengers. A fixed list: no other host is ever followed. */
export const shortLinkHosts: ReadonlySet<string> = new Set(['a.co', 'amzn.to', 'amzn.eu', 'amzn.asia', 'ebay.us', 'share.google']);

/** Google's "Share" links (share.google/<id>) pass through www.google.com/share.google?q=<id> before the shared page. */
const googleShareHop = (url: URL) => url.hostname === 'www.google.com' && url.pathname === '/share.google';

export function isShortLink(url: URL) {
  return shortLinkHosts.has(url.hostname.toLowerCase()) || googleShareHop(url);
}

/** m.<store> (a phone's share link) reads as www.<store> when that is a supported storefront. */
export function desktopStoreUrl(url: URL) {
  const host = url.hostname.toLowerCase();
  if (!host.startsWith('m.')) return url;
  const desktop = 'www.' + host.slice(2);
  if (!isSupportedStoreHost(desktop)) return url;
  const next = new URL(url.href);
  next.hostname = desktop;
  return next;
}

/**
 * The link in what the customer pasted: share sheets send "Look at this! https://ebay.us/xyz" or the product name and
 * the link on two lines. The first web address in the text, otherwise the text as it was.
 */
export function linkFromText(text: string) {
  const raw = text.trim();
  if (/^https?:\/\/\S+$/i.test(raw)) return raw;
  return raw.match(/https:\/\/[^\s<>"'«»]+/i)?.[0]?.replace(/[.,;:!?)\]]+$/, '') ?? raw;
}

/**
 * Click-tracking wrappers whose target is in the link itself (no request): Google's /url, Facebook's and Instagram's
 * outbound links, VK's away.php and eBay's rover affiliate links. The inner link must itself be a public HTTPS link;
 * the store allowlist then applies to it as to any other link.
 */
export function unwrapRedirectLink(url: URL): URL {
  let current = url;
  for (let depth = 0; depth < 3; depth++) {
    const host = current.hostname.toLowerCase();
    const inner = /^(?:www\.)?google\.[a-z.]+$/.test(host) && current.pathname === '/url' ? current.searchParams.get('q') ?? current.searchParams.get('url')
      : /^(?:l|lm)\.facebook\.com$/.test(host) && current.pathname === '/l.php' ? current.searchParams.get('u')
      : host === 'l.instagram.com' ? current.searchParams.get('u')
      : /^(?:m\.)?vk\.com$/.test(host) && current.pathname === '/away.php' ? current.searchParams.get('to')
      : /^rover\.ebay\.[a-z.]+$/.test(host) ? current.searchParams.get('mpre')
      : null;
    if (!inner) return current;
    try { current = validateManualSourceUrl(inner); } catch { return current; }
  }
  return current;
}

/**
 * eBay links that name an item without being its /itm/ page — the app's universal link (/ulk/itm/<id>), an order or
 * message page with ?itemid=<id>, a mobile page — read as https://www.<ebay site>/itm/<id>, keeping a chosen
 * variation (?var=). Other links are returned as they are.
 */
export function ebayItemLink(url: URL): URL {
  const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
  if (!isEbayStoreHost(host) || host === 'ebay.us') return url;
  // Already an item page (desktopStoreUrl turns m. into www.): its own query keys are left to canonicalProductUrl.
  if (/^\/itm\/(?:[^/]+\/)?\d{9,15}\/?$/i.test(url.pathname)) return url;
  const id = url.pathname.match(/^\/(?:ulk\/)?itm\/(?:[^/]+\/)?(\d{9,15})\/?$/i)?.[1]
    ?? (/^\/(?:itm|vod|mye|cnt|ws|sch|ulk)(?:\/|$)/i.test(url.pathname) || url.pathname === '/' ? (url.searchParams.get('itemid') ?? url.searchParams.get('itemId') ?? url.searchParams.get('item'))?.match(/^\d{9,15}$/)?.[0] : undefined);
  if (!id) return url;
  const next = new URL(`https://www.${host}/itm/${id}`);
  const variation = url.searchParams.get('var');
  if (variation && /^\d{1,20}$/.test(variation)) next.searchParams.set('var', variation);
  return next;
}

/** Every link fix that needs no request: the text around a link, tracking wrappers, eBay item forms, phone pages. */
export function normalizeImportLink(value: string): URL {
  return desktopStoreUrl(ebayItemLink(unwrapRedirectLink(validateManualSourceUrl(linkFromText(value)))));
}

type ShortLinkFetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * The store page behind a short link: up to `maxHops` redirects read with redirect:'manual' (the page itself is never
 * downloaded), within `timeoutMs` in all. Every hop must be a public HTTPS URL; the result must be a supported store
 * that is not itself a short link. Anything else (no Location, a timeout, a page outside the allowlist) returns the
 * link as it was, so the import goes on exactly as before. A Google share link takes one more hop (its own page).
 */
export async function expandShortLink(url: URL, fetcher: ShortLinkFetch = fetch, {maxHops = 3, timeoutMs = 3_000}: {maxHops?: number; timeoutMs?: number} = {}): Promise<URL> {
  if (!isShortLink(url)) return url;
  const signal = AbortSignal.timeout(timeoutMs);
  const hops = url.hostname === 'share.google' ? maxHops + 1 : maxHops;
  let current = url;
  try {
    for (let hop = 0; hop < hops; hop++) {
      const response = await fetcher(current.href, {method: 'GET', redirect: 'manual', signal, headers: {accept: 'text/html'}});
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get('location');
      if (response.status < 300 || response.status > 399 || !location) return url;
      const next = desktopStoreUrl(ebayItemLink(unwrapRedirectLink(validateManualSourceUrl(new URL(location, current).href))));
      if (!isShortLink(next)) return isSupportedStoreHost(next.hostname) && !googleShareHop(next) && !/^(?:www\.)?google\./.test(next.hostname) ? next : url;
      current = next;
    }
  } catch {
    // A timeout, a refused hop or a malformed Location: the original link is imported as before.
  }
  return url;
}
