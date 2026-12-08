import {dedupeSafeImages, extractProduct, inferProductCategory, declarationFor, type Extracted} from './extract.ts';
import {detectBotChallenge, linkPartial, pagePartial, validateManualSourceUrl} from './fetch.ts';
import {isMerchantChallengePage} from './challenge.ts';
import {extractShopify, isShopifyStorefrontPage, shopifyPageCurrency, shopifyProductEndpoints} from './shopify.ts';
import {shopifyShopHandle} from './brand-name.ts';
import {storefrontRegion} from './storefront-region.ts';
import {normalizeMerchantVariants} from './variant-normalization.ts';

/**
 * "Any store" (owner, 8.12.2026): a public HTTPS product page of a store outside the allowlist is read once, directly
 * from the VPS (never through the Tashkent gateway or a proxy), and only ever prefills the hand-filled form. The answer
 * is marked «магазин не проверен Atlas»: the customer confirms it against the page, the cart never treats its price as
 * checked (lib/importer/manual-fallback.ts: no store check for a host outside the list, only the confirmed snapshot)
 * and the operator compares it with the store before buying. It is never cached and never updates the catalog.
 *
 * SSRF boundary, for every hop of the request:
 * - only https (an http link the customer pasted is read as https on the default port), no user:password, no port;
 * - a DNS name with an alphabetic top-level domain: no IP literal in any spelling (dotted, decimal, octal, hex, IPv6);
 * - the name is resolved by our own lookup at connection time and every address it returns must be public
 *   (isPublicAddress): the address that is checked is the address that is connected, so DNS rebinding cannot swap it;
 * - redirects are followed by hand (at most 4), each new address checked again from the start;
 * - no cookies are sent or kept, no keep-alive agent, a 10 s budget, 3 MB of HTML (2 MB of JSON) after decompression.
 */

/** IPv4 ranges that are never a public store: this network, private, CGNAT, loopback, link-local (cloud metadata),
 *  IETF protocol assignments, documentation, benchmarking, 6to4 relay, multicast, reserved and broadcast. */
const privateV4: [number, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [v4Number(base as string)!, bits as number]);

function v4Number(address: string): number | undefined {
  const parts = address.split('.');
  if (parts.length !== 4 || !parts.every(part => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)) return undefined;
  return parts.reduce((sum, part) => sum * 256 + Number(part), 0);
}

function publicV4(address: string) {
  const value = v4Number(address);
  if (value === undefined) return false;
  return !privateV4.some(([base, bits]) => Math.floor(value / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
}

/** The eight 16-bit groups of an IPv6 address (with an embedded IPv4 tail), or undefined when it is not one. */
function v6Groups(address: string): number[] | undefined {
  let text = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (text.includes('%')) return undefined; // a zone index is a link-local interface, never a store
  const tail = text.match(/:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (tail) {
    const value = v4Number(tail);
    if (value === undefined) return undefined;
    text = text.slice(0, -tail.length) + ((value >>> 16) & 0xffff).toString(16) + ':' + (value & 0xffff).toString(16);
  }
  const halves = text.split('::');
  if (halves.length > 2) return undefined;
  const part = (value: string) => value ? value.split(':') : [];
  const head = part(halves[0]), rest = halves.length === 2 ? part(halves[1]) : [];
  if (![...head, ...rest].every(group => /^[0-9a-f]{1,4}$/.test(group))) return undefined;
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  return [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest].map(group => parseInt(group, 16));
}

/** True only for a globally routable unicast address; anything unparsable is refused. */
export function isPublicAddress(address: string): boolean {
  if (v4Number(address) !== undefined) return publicV4(address);
  const groups = v6Groups(address);
  if (!groups) return false;
  const v4 = (high: number, low: number) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  // ::ffff:a.b.c.d (mapped) and 64:ff9b::a.b.c.d (NAT64) reach an IPv4 address: that address decides.
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) return publicV4(v4(groups[6], groups[7]));
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every(group => group === 0)) return publicV4(v4(groups[6], groups[7]));
  const first = groups[0];
  // Only global unicast (2000::/3) is a store; inside it: Teredo 2001::/32, ORCHID and documentation 2001:db8::/32,
  // 6to4 2002::/16 (an IPv4 address in disguise) and the 3fff::/20 documentation block are refused.
  if (first < 0x2000 || first > 0x3fff) return false;
  if (first === 0x2001 && (groups[1] === 0 || groups[1] === 0xdb8 || groups[1] >= 0x10 && groups[1] <= 0x2f)) return false;
  if (first === 0x2002) return false;
  if (first === 0x3fff && groups[1] <= 0x0fff) return false;
  return true;
}

/**
 * The link as the any-store reader accepts it: https (http on the default port becomes https), no credentials, no
 * port, a DNS name ending in an alphabetic top-level domain. Throws otherwise; makes no request.
 */
export function anyStoreUrl(value: string | URL): URL {
  const raw = new URL(String(value).trim());
  if (raw.protocol === 'http:' && !raw.port) raw.protocol = 'https:';
  const url = validateManualSourceUrl(raw.href);
  // Every IPv4 spelling (127.0.0.1, 2130706433, 0177.0.0.1, 0x7f.1) ends in a numeric or hex label; a top-level
  // domain is letters. A name that resolves to a private address (127.0.0.1.nip.io) is refused when connecting.
  const tld = url.hostname.split('.').at(-1) ?? '';
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) throw Error('Нужна публичная HTTPS-ссылка на страницу товара.');
  return url;
}

export class AnyStoreBlockedAddressError extends Error {
  readonly code = 'EADDRBLOCKED';
  constructor() { super('The store address is not a public address.'); this.name = 'AnyStoreBlockedAddressError'; }
}

type LookupAddress = {address: string; family: number};
type DnsLookup = (hostname: string, options: {all: true; verbatim?: boolean}, callback: (error: Error | null, addresses: LookupAddress[]) => void) => void;
type LookupCallback = (error: Error | null, address: string | LookupAddress[], family?: number) => void;

/**
 * A net/tls `lookup` that resolves the name itself and refuses it unless every address is public. Passed to the
 * connection, so the socket connects only to an address this function returned.
 */
export function guardedLookup(dnsLookup: DnsLookup) {
  return (hostname: string, options: {all?: boolean; family?: number} | number | undefined, callback: LookupCallback) => {
    const all = typeof options === 'object' && options !== null && Boolean(options.all);
    dnsLookup(hostname, {all: true, verbatim: true}, (error, addresses) => {
      if (error) return callback(error, all ? [] : '', 0);
      const list = Array.isArray(addresses) ? addresses : [];
      if (!list.length || list.some(entry => !isPublicAddress(entry.address))) return callback(new AnyStoreBlockedAddressError(), all ? [] : '', 0);
      if (all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

export type HopAnswer = {status: number; location?: string; contentType?: string; body?: string};
/** One request to one URL, no redirects followed; the production one is nodeTransport. */
export type HopTransport = (url: URL, format: 'html' | 'json', signal: AbortSignal) => Promise<HopAnswer>;

const maxHtmlBytes = 3_000_000;
const maxJsonBytes = 2_000_000;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

/** The VPS transport: Node's https with the guarded lookup, no agent (no shared sockets), no cookies. */
export async function nodeTransport(): Promise<HopTransport | undefined> {
  // Workers have no raw sockets to pin; the mode is for the Node server on the VPS only.
  if (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers') return undefined;
  let https: typeof import('node:https'), dns: typeof import('node:dns'), zlib: typeof import('node:zlib');
  try { [https, dns, zlib] = await Promise.all([import('node:https'), import('node:dns'), import('node:zlib')]); } catch { return undefined; }
  if (typeof https.request !== 'function' || typeof dns.lookup !== 'function') return undefined;
  const lookup = guardedLookup(dns.lookup as unknown as DnsLookup);
  return (url, format, signal) => new Promise<HopAnswer>((resolve, reject) => {
    const limit = format === 'html' ? maxHtmlBytes : maxJsonBytes;
    const request = https.request(url, {
      method: 'GET', agent: false, lookup: lookup as never, signal, timeout: 8_000,
      headers: {
        'User-Agent': userAgent, 'Accept-Language': 'en-US,en;q=0.9', 'Accept-Encoding': 'gzip, deflate, br',
        Accept: format === 'json' ? 'application/json' : 'text/html,application/xhtml+xml',
      },
    }, response => {
      const status = response.statusCode ?? 0;
      const location = typeof response.headers.location === 'string' ? response.headers.location : undefined;
      const contentType = String(response.headers['content-type'] ?? '');
      if (status >= 300 && status < 400 || status !== 200) { response.resume(); return resolve({status, location, contentType}); }
      const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase();
      const stream = encoding === 'br' ? response.pipe(zlib.createBrotliDecompress()) : encoding === 'gzip' ? response.pipe(zlib.createGunzip())
        : encoding === 'deflate' ? response.pipe(zlib.createInflate()) : response;
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length;
        // Counted after decompression, so a small compressed bomb stops at the same cap.
        if (size > limit) { request.destroy(); stream.destroy(); reject(Object.assign(new Error('response_limit'), {code: 'ERESPONSELIMIT'})); return; }
        chunks.push(chunk);
      });
      stream.on('end', () => resolve({status, contentType, body: Buffer.concat(chunks, size).toString('utf8')}));
      stream.on('error', reject);
    });
    request.on('timeout', () => request.destroy(Object.assign(new Error('timeout'), {name: 'TimeoutError'})));
    request.on('error', reject);
    request.end();
  });
}

export class AnyStoreReadError extends Error {
  readonly reason: 'address' | 'redirect' | 'blocked' | 'response' | 'timeout' | 'network' | 'incomplete';
  constructor(reason: AnyStoreReadError['reason'], message: string = reason) { super(message); this.name = 'AnyStoreReadError'; this.reason = reason; }
}

/** The page behind a link: redirects followed by hand, every hop validated again (its address checked when connecting). */
export async function readAnyStorePage(start: URL, transport: HopTransport, signal: AbortSignal, format: 'html' | 'json' = 'html', maxHops = 4) {
  let url = anyStoreUrl(start);
  for (let hop = 0; hop <= maxHops; hop++) {
    let answer: HopAnswer;
    try { answer = await transport(url, format, signal); }
    catch (error) {
      if (error instanceof AnyStoreBlockedAddressError || (error as {code?: string})?.code === 'EADDRBLOCKED') throw new AnyStoreReadError('address');
      if ((error as {code?: string})?.code === 'ERESPONSELIMIT') throw new AnyStoreReadError('response', 'response_limit');
      const name = (error as Error)?.name;
      throw new AnyStoreReadError(name === 'TimeoutError' || name === 'AbortError' || signal.aborted ? 'timeout' : 'network');
    }
    if (answer.status >= 300 && answer.status < 400) {
      if (!answer.location || hop === maxHops) throw new AnyStoreReadError('redirect');
      // The next hop must pass the same checks as the link itself: https, no credentials or port, a DNS name.
      try { url = anyStoreUrl(new URL(answer.location, url).href); } catch { throw new AnyStoreReadError('redirect'); }
      if (url.protocol !== 'https:' || new URL(answer.location, url).protocol === 'http:') throw new AnyStoreReadError('redirect');
      continue;
    }
    if (answer.status === 401 || answer.status === 403 || answer.status === 429) throw new AnyStoreReadError('blocked', `HTTP ${answer.status}`);
    if (answer.status !== 200 || answer.body === undefined) throw new AnyStoreReadError('response', `HTTP ${answer.status}`);
    const typeOk = format === 'html' ? /(?:text\/html|application\/xhtml\+xml)/i.test(answer.contentType ?? '') : /json|javascript/i.test(answer.contentType ?? '');
    if (!typeOk) throw new AnyStoreReadError('response', 'content-type');
    return {url, text: answer.body};
  }
  throw new AnyStoreReadError('redirect');
}

export const unverifiedStoreWarning = 'Магазин не проверен Atlas: данные прочитаны со страницы автоматически. Сверьте название, цену, валюту и вариант со страницей магазина — оператор Atlas подтвердит цену перед выкупом.';

export type AnyStoreResult = {
  /** The prefill for the hand-filled form; never a checked quote. */
  partial: Extracted;
  /** The page gave a name, a price and a currency. */
  complete: boolean;
  /** Why nothing (or little) was read, for the monitor; never shown to customers. */
  reason?: AnyStoreReadError['reason'];
};

/**
 * Reads a store page outside the allowlist for the hand-filled form. Never throws for a store problem: a wall, a
 * timeout or a page without product data give the link's own prefill and a reason.
 */
export async function fetchAnyStoreProduct(value: string, transport: HopTransport, {timeoutMs = 10_000}: {timeoutMs?: number} = {}): Promise<AnyStoreResult> {
  const start = anyStoreUrl(value);
  // A timer of our own, cleared when the read ends: AbortSignal.timeout's timer is unref'd and on Node 22 an await on
  // it alone can leave the event loop with nothing to wait for.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(Object.assign(new Error('timeout'), {name: 'TimeoutError'})), timeoutMs);
  try { return await readForForm(start, transport, controller.signal); }
  finally { clearTimeout(timer); }
}

async function readForForm(start: URL, transport: HopTransport, signal: AbortSignal): Promise<AnyStoreResult> {
  const fallback = (reason: AnyStoreReadError['reason'], partial: Extracted = linkPartial(start.href)): AnyStoreResult =>
    ({partial: mark(partial, start), complete: false, reason});
  let page: {url: URL; text: string};
  try { page = await readAnyStorePage(start, transport, signal); }
  catch (error) { return fallback(error instanceof AnyStoreReadError ? error.reason : 'network'); }
  if (detectBotChallenge(page.text) || isMerchantChallengePage(page.text)) return fallback('blocked');
  let extracted: Extracted;
  try { extracted = extractProduct(page.text, page.url.href); }
  catch { return fallback('incomplete', pagePartial(page.text, page.url.href)); }
  // A Shopify store: its public /products/<handle>.js gives every option and its price in the page's currency.
  const shopify = /\/products\//.test(page.url.pathname) && isShopifyStorefrontPage(page.text) ? shopifyProductEndpoints(page.url) : undefined;
  const shopifyCurrency = shopify ? shopifyPageCurrency(page.text) : undefined;
  if (shopify && shopifyCurrency && (!(extracted.price ?? 0) || !extracted.variants?.length)) {
    try {
      const json = await readAnyStorePage(shopify.product, transport, signal, 'json');
      const siteName = page.text.match(/<meta[^>]*property\s*=\s*["']og:site_name["'][^>]*content\s*=\s*["']([^"']{1,80})["']/i)?.[1];
      const read = extractShopify(JSON.parse(json.text), {currency: shopifyCurrency}, page.url.href, {anyStore: true, siteName, shopHandle: shopifyShopHandle(page.text)});
      if (read.title && (read.price || read.variants?.some(variant => variant.price))) extracted = {...read, method: 'Shopify public product JSON'};
    } catch { /* the page's own data stays */ }
  }
  const region = storefrontRegion(page.url);
  const images = dedupeSafeImages([extracted.image, ...(extracted.images ?? [])], page.url.href);
  // Currency only from the page; when the page priced without naming one, the storefront's usual currency is offered
  // for the customer to confirm, with a warning.
  const currency = extracted.currency || undefined;
  const guessed = !currency && extracted.price !== undefined && region ? region.currency : undefined;
  const title = extracted.title;
  const category = extracted.category ?? inferProductCategory(title ?? '', extracted.brand ?? '');
  const partial: Extracted = normalizeMerchantVariants({
    ...extracted,
    sourceUrl: start.href,
    image: images[0], images,
    currency: currency ?? guessed,
    category,
    declarationDescription: extracted.declarationDescription ?? declarationFor(category, title ?? '', extracted.brand ?? ''),
    country: region?.country ?? extracted.country,
    warnings: [...(guessed ? [`Магазин не указал валюту: предложена ${guessed} по стране витрины — проверьте её.`] : []), ...(extracted.warnings ?? [])],
    method: `${extracted.method ?? 'page'} · магазин не проверен Atlas`,
  });
  const complete = Boolean(title && currency && (partial.price || partial.variants?.some(variant => variant.price)));
  return {partial: mark(partial, start), complete, ...(complete ? {} : {reason: 'incomplete' as const})};
}

function mark(partial: Extracted, start: URL): Extracted {
  return {...partial, sourceUrl: start.href, warnings: [unverifiedStoreWarning, ...(partial.warnings ?? []).filter(item => item !== unverifiedStoreWarning)]};
}
