import {PUMA_GRAPHQL, applyPumaSizes, pumaGuestLogonBody, pumaGuestToken, pumaHeaders, pumaProductId, pumaSizesBody} from './puma.ts';
import {normalizeMerchantVariants} from './variant-normalization.ts';
import {adidasListingFamily,declarationFor,dedupeSafeImages,extractAdidasProduct,extractProduct,inferProductCategory,safeImage,type Extracted} from './extract.ts';
import {extractTarget, targetRequest} from './target.ts';
import {extractHm, hmRequest} from './hm.ts';
import {extractUniqlo, uniqloRequest} from './uniqlo.ts';
import {extractShopify, isShopifyStorefrontPage, shopifyEndpoints, shopifyPageCurrency, shopifyProductEndpoints} from './shopify.ts';
import {completeNewBalanceProduct, isNewBalanceHost, newBalanceModelUrl} from './newbalance.ts';
import {shopifyShopHandle} from './brand-name.ts';
import {extractVictoriasSecret, victoriasSecretRequest} from './victoriassecret.ts';
import {fillUltaVariantPrices, isUltaExtraction} from './ulta.ts';
import {isEbayStoreHost,isManualEntryStoreHost,isSupportedStoreHost,supportedStoreCount} from './stores.ts';
import {applyMerchantProfile, merchantProfileForUrl} from './merchant-profiles.ts';
import {casioUkWatchModel, isKnownNonProductImportUrl, isMerchantProductUrl, ProductPageRequiredError, sameMerchantRedirect} from './source-identity.ts';
import {isMerchantChallengePage} from './challenge.ts';
import {EbayBrowseApiError, EbayListingUnavailableError, EbayManualReviewError, fetchEbayProduct, type EbayBrowseConfig} from './ebay.ts';
import {BrightDataApiError, BrightDataPendingError, brightDataCollectionRunning, brightDataStoreNames, brightDataTarget, fetchBrightDataProduct, type BrightDataRuntime} from './brightdata.ts';
export {supportedStoreCount};

/** HTTP status, bot-wall vendor and egress engine attempts behind a fallback. */
export type ImportDiagnostic = {status?: number; vendor?: string; engine?: string; attempts?: string; note?: string};

/** The egress proxy reports the engine that answered and every attempt it made. */
function responseDiagnostic(response: Response, extra: ImportDiagnostic = {}): ImportDiagnostic {
  const engine = response.headers.get('x-atlas-engine') ?? undefined;
  // The routes tried before this answer (route-ladder.ts), then the engines the answering proxy tried.
  const attempts = [response.headers.get('x-atlas-routes'), response.headers.get('x-atlas-attempts')].filter(Boolean).join(' | ') || undefined;
  return {status: response.status, ...(engine ? {engine} : {}), ...(attempts ? {attempts} : {}), ...extra};
}

/** Operator-facing summary, e.g. "HTTP 403 · защита akamai · fetch:403 impersonate:200". */
export function describeImportDiagnostic(diagnostic?: ImportDiagnostic) {
  if (!diagnostic) return '';
  return [diagnostic.status ? `HTTP ${diagnostic.status}` : '', diagnostic.vendor === 'oversize' ? 'страница больше 6 МБ' : diagnostic.vendor ? `защита ${diagnostic.vendor}` : '', diagnostic.attempts ?? diagnostic.engine ?? '', diagnostic.note ?? ''].filter(Boolean).join(' · ');
}

/** Logs carry the store, never the customer's product URL. */
function hostOf(value: string) {
  try { return new URL(value).hostname; } catch { return 'unknown'; }
}

function withDiagnostic<T extends ManualEntryFallbackError>(error: T, diagnostic: ImportDiagnostic): T {
  error.diagnostic = {...error.diagnostic, ...diagnostic};
  return error;
}

/** Recoverable import failure: the customer may review and explicitly confirm
 * manually entered details when a merchant does not expose a public response. */
export class ManualEntryFallbackError extends Error {
  readonly partial?: Extracted;
  /** 'pending': a Bright Data collection is still running; ask again after retryAfterMs (app/api/import answers 202).
   * 'manual': a store Atlas does not read at all (manualEntryStoreRoots); the customer fills in the details.
   * 'parse': the store answered a page but Atlas's own reader failed on it (diagnostic.note names the error). */
  readonly reason: 'blocked' | 'network' | 'upstream' | 'response' | 'redirect' | 'timeout' | 'incomplete' | 'pending' | 'manual' | 'parse' | 'unknown';
  /** What the merchant answered, for logs and the operator; never shown to customers. */
  diagnostic?: ImportDiagnostic;
  retryAfterMs?: number;
  constructor(message = 'Магазин временно не отдал данные товара. Заполните и подтвердите цену, валюту и выбранный вариант вручную; Atlas сверит цену и валюту, если получит ответ.', partial?: Extracted, reason: ManualEntryFallbackError['reason'] = 'unknown') {
    super(message);
    this.name = 'ManualEntryFallbackError';
    this.partial = partial;
    this.reason = reason;
  }
}

/** Validate a user-supplied public merchant URL without making a request. */
export function validateManualSourceUrl(value: string) {
  const u = new URL(value);
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  const validDnsHost = host.length <= 253 && labels.length >= 2 && labels.every(label =>
    label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
  );
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !validDnsHost ||
      /^\d[\d.]*$/.test(host) || /(?:^|\.)(?:localhost|local|internal|test|invalid)$/i.test(host))
    throw Error('Нужна публичная HTTPS-ссылка на страницу товара.');
  u.hostname = host;
  u.hash = '';
  return u;
}

/** A link outside the store allowlist; `code` is localized by serverError with {count} = supportedStoreCount. */
export class UnsupportedStoreError extends Error {
  readonly code = 'err_72';
  readonly supportedStoreCount: number;
  constructor(count = supportedStoreCount) {
    super('Этого магазина нет в списке поддерживаемых. Вставьте ссылку из одного из ' + count + ' магазинов или заполните товар вручную.');
    this.name = 'UnsupportedStoreError';
    this.supportedStoreCount = count;
  }
}

export function allowedUrl(value: string) {
  const u = validateManualSourceUrl(value);
  if (!isSupportedStoreHost(u.hostname)) throw new UnsupportedStoreError();
  return u;
}

function finalizeExtraction(extracted:Extracted,sourceUrl:string){
  const images=dedupeSafeImages([extracted.image,...(extracted.images??[])],sourceUrl);
  const result=normalizeMerchantVariants({...extracted,image:images[0]??extracted.image,images});
  const hasProductPrice=typeof result.price==='number'&&Number.isFinite(result.price)&&result.price>0;
  const hasVariantPrice=(result.variants??[]).some(variant=>typeof variant.price==='number'&&Number.isFinite(variant.price)&&variant.price>0);
  if(!result.title||(!hasProductPrice&&!hasVariantPrice)||!result.currency){
    const missing=[!result.title?'название':'',!hasProductPrice&&!hasVariantPrice?'цену':'',!result.currency?'валюту':''].filter(Boolean).join(', ');
    throw new ManualEntryFallbackError(/^ebay\./i.test(new URL(sourceUrl).hostname)
      ? 'eBay не предоставил полные публичные данные объявления. Проверьте карточку и подтвердите цену и вариант вручную.'
      : `Магазин отдал страницу без структурированных данных товара (не найдено: ${missing}). Заполните и подтвердите недостающие поля вручную.`,result,'incomplete');
  }
  return result;
}

/** A product price, or a price on at least one option. */
function quoted(extracted: Extracted) {
  const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
  return positive(extracted.price) || (extracted.variants ?? []).some(variant => positive(variant.price));
}

const AMAZON_US_POSTAL_CODE = '19701';
const AMAZON_US_HOST = 'amazon.com';
const browserUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const adidasUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';
// Amazon's anonymous product endpoint serves a bot-check shell to the generic
// Node/Chrome signature. Keep this public browser profile isolated to Amazon;
// it is not an authentication credential or a customer session.
const amazonUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';

export function isAmazonUsUrl(url: URL) {
  return url.hostname.toLowerCase().replace(/^www\./, '') === AMAZON_US_HOST;
}

/**
 * The delivery location an Amazon storefront prices for. amazon.com: the US ZIP through its "Deliver to" endpoint.
 * amazon.de: a Berlin postcode through the newer glow endpoint (the /gp/ one answers 301 there) — an address in
 * Uzbekistan hides the buy box ("cannot be dispatched to your selected delivery location", 30.11.2026).
 * amazon.de also names its own currency: Amazon shows prices in the visitor's currency unless `i18n-prefs` names one,
 * and the Berlin page read from the US VPS came without a euro price (8.12.2026). Like amazon.com's USD, the cookie is
 * set again before every request, whatever Amazon answered.
 */
type AmazonLocation = {host: string; countryCode: string; zipCode: string; endpoint: string; cookies: [string, string][]; body: Record<string, string>};
const amazonLocations: Record<string, AmazonLocation> = {
  [AMAZON_US_HOST]: {host: AMAZON_US_HOST, countryCode: 'US', zipCode: AMAZON_US_POSTAL_CODE, endpoint: 'https://www.amazon.com/gp/delivery/ajax/address-change.html',
    cookies: [['i18n-prefs', 'USD'], ['lc-main', 'en_US']],
    body: {locationType: 'LOCATION_INPUT', countryCode: 'US', zipCode: AMAZON_US_POSTAL_CODE, storeContext: 'generic', deviceType: 'web', pageType: 'Gateway', actionSource: 'glow', almBrandId: 'undefined'}},
  'amazon.de': {host: 'amazon.de', countryCode: 'DE', zipCode: '10115', endpoint: 'https://www.amazon.de/portal-migration/hz/glow/address-change?actionSource=glow',
    cookies: [['i18n-prefs', 'EUR']],
    body: {locationType: 'LOCATION_INPUT', zipCode: '10115', storeContext: 'generic', deviceType: 'web', pageType: 'Detail', actionSource: 'glow'}},
};
export function amazonLocationFor(url: URL): AmazonLocation | undefined {
  return amazonLocations[url.hostname.toLowerCase().replace(/^www\./, '')];
}

function adidasProductApiUrls(start: URL) {
  if (start.hostname.toLowerCase().replace(/^www\./, '') !== 'adidas.com') return;
  const segments = start.pathname.split('/').filter(Boolean);
  const id = segments.at(-1)?.replace(/\.html$/i, '');
  const slug = segments.at(-2);
  const locale = segments[0]?.match(/^[a-z]{2}(?:[-_][a-z]{2})?$/i)?.[0].toLowerCase() ?? 'us';
  if (!id || !slug || !/^[a-z0-9][a-z0-9_-]{2,31}$/i.test(id) || !/^[a-z0-9][a-z0-9_.-]{1,100}$/i.test(slug)) return;
  const product = new URL(`https://www.adidas.com/api/search/product/${encodeURIComponent(id)}`);
  product.searchParams.set('sitePath', locale);
  const listing = new URL('https://www.adidas.com/api/plp/content-engine');
  listing.searchParams.set('sitePath', locale);
  listing.searchParams.set('query', slug);
  // adidas.com and www.adidas.com are served by different edge routes. A
  // server-side request can be rate-limited on the www route while the same
  // public JSON remains available on the apex route; both are fixed,
  // credential-free Adidas origins.
  const fallbackProduct = new URL(product.href.replace('https://www.adidas.com/', 'https://adidas.com/'));
  const fallbackListing = new URL(listing.href.replace('https://www.adidas.com/', 'https://adidas.com/'));
  return {product, listing, fallbackProduct, fallbackListing};
}

type PublicRequestOptions = {
  minimalApi?: boolean;
  referer?: string;
  userAgent?: string;
  /** Some public merchant APIs reject browser client-hint headers as bot signals. */
  clientHints?: boolean;
  /** Fixed same-merchant origins that may be used during a safe redirect. */
  allowedOrigins?: string[];
  productPage?: boolean;
};
export type MerchantFetch = ((input: string | URL, init?: RequestInit) => Promise<Response>) & {
  ebayBrowseConfig?: () => EbayBrowseConfig;
  /** Bright Data for Walmart (lib/importer/brightdata.ts); undefined when the key or D1 is missing. */
  brightData?: () => Promise<BrightDataRuntime | undefined>;
};

async function brightDataRuntime(url: URL, fetcher: MerchantFetch) {
  if (!brightDataTarget(url) || !fetcher.brightData) return;
  try { return await fetcher.brightData(); } catch (error) { console.warn('[brightdata] stage=configuration ' + (error as Error).message.slice(0, 120)); }
}

/** A Walmart collection already started for this link: keep polling it instead of opening the store page again. */
async function brightDataRunning(url: URL, fetcher: MerchantFetch) {
  const runtime = await brightDataRuntime(url, fetcher);
  return runtime ? brightDataCollectionRunning(url, runtime).catch(() => false) : false;
}

/** Walmart through Bright Data when it is on for the link; undefined lets the importer continue with its own path. */
async function brightDataProduct(url: URL, fetcher: MerchantFetch) {
  const target = brightDataTarget(url);
  const runtime: BrightDataRuntime | undefined = await brightDataRuntime(url, fetcher);
  if (!target || !runtime) return;
  try {
    const product = await fetchBrightDataProduct(url, runtime);
    return product ? finalizeExtraction(product, url.href) : undefined;
  } catch (error) {
    if (error instanceof BrightDataPendingError) {
      const pending = new ManualEntryFallbackError(`${brightDataStoreNames[error.store]} отдаёт данные через сервис сбора — это занимает до полуминуты. Atlas повторит запрос сам.`, {sourceUrl: url.href, brand: brightDataStoreNames[error.store], warnings: []}, 'pending');
      pending.retryAfterMs = error.retryAfterMs;
      pending.diagnostic = {engine: 'brightdata'};
      throw pending;
    }
    if (error instanceof ManualEntryFallbackError) throw withDiagnostic(error, {engine: 'brightdata'});
    // Logs carry the store and the stage, never the product URL or the key.
    console.warn('[brightdata] ' + JSON.stringify({store: target.store, stage: error instanceof BrightDataApiError ? error.stage : 'unknown', status: error instanceof BrightDataApiError ? error.status : undefined, error: (error as Error).name}));
  }
}

function requestHeaders(format: 'html' | 'json', cookie?: string, userAgent = browserUserAgent, referer?: string, options: Pick<PublicRequestOptions, 'clientHints'|'minimalApi'> = {}) {
  return {
    Accept: format === 'json' ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml',
    'User-Agent': userAgent,
    'Accept-Language': 'en-US,en;q=0.9',
    'Cache-Control': 'no-cache',
    ...(referer ? {
      Referer: referer,
      Origin: new URL(referer).origin,
      ...(!options.minimalApi?{'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-Mode': format === 'json' ? 'cors' : 'navigate',
      'Sec-Fetch-Dest': format === 'json' ? 'empty' : 'document'}:{}),
      ...(format === 'json' && options.clientHints !== false && !options.minimalApi ? {
        'X-Requested-With': 'XMLHttpRequest',
        'Sec-CH-UA': '"Chromium";v="152", "Not?A_Brand";v="24", "Google Chrome";v="152"',
        'Sec-CH-UA-Mobile': '?0',
        'Sec-CH-UA-Platform': '"Windows"',
      } : {}),
    } : {}),
    ...(cookie ? {Cookie: cookie} : {}),
  };
}

// The egress proxy passes up to 6 MB (proxy-client.mjs); product pages with a large client state (Amazon, Walmart,
// headless Shopify) are read whole up to that size instead of failing at 3 MB.
const maxHtmlBytes = 6_000_000;

async function readBody(response: Response, format: 'html' | 'json', maxBytes = format === 'html' ? maxHtmlBytes : 1_000_000) {
  const contentType = response.headers.get('content-type') ?? '';
  const validType = format === 'html' ? /(?:text\/html|application\/xhtml\+xml)/i.test(contentType) : /json|javascript/i.test(contentType);
  if (!response.ok || !validType) {
    console.error('Public merchant response rejected', {host: hostOf(response.url), status: response.status, contentType, format});
    await response.body?.cancel();
    const reason = !response.ok
      ? response.status === 401 || response.status === 403 || response.status === 429 ? 'blocked' : response.status >= 500 ? 'upstream' : 'response'
      : 'response';
    throw withDiagnostic(new ManualEntryFallbackError(undefined, undefined, reason), responseDiagnostic(response));
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ManualEntryFallbackError(undefined, undefined, 'response');
  let size = 0, text = '';
  const decoder = new TextDecoder();
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw withDiagnostic(new ManualEntryFallbackError(undefined, undefined, 'response'), responseDiagnostic(response, {vendor: 'oversize'}));
    }
    text += decoder.decode(value, {stream: true});
  }
  return text + decoder.decode();
}

/** Network failures are not evidence that a listing is unavailable. */
async function merchantFetch(input: string | URL, init: RequestInit, fetcher: MerchantFetch = fetch) {
  try {
    return await fetcher(input, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    // A step's own time limit (AbortSignal.timeout) or every route running out of time is a timeout, not a refusal.
    const failure = error as {name?: string; routes?: string; timedOut?: boolean; message?: string} | undefined;
    const timedOut = failure?.name === 'TimeoutError' || failure?.timedOut === true;
    throw withDiagnostic(new ManualEntryFallbackError(undefined, undefined, timedOut ? 'timeout' : 'network'),
      failure?.routes ? {attempts: failure.routes} : {note: String(failure?.name ?? 'Error') + (timedOut ? '' : ': ' + String(failure?.message ?? '').slice(0, 80))});
  }
}

function responseCookies(response: Response) {
  const headers = response.headers as Headers & {getSetCookie?: () => string[]};
  const raw = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,=\s]+=[^;,]*)/);
  return raw.map(line => line.match(/^\s*([^=;,\s]+)=([^;]*)/)?.slice(1) as [string, string] | undefined).filter((pair): pair is [string, string] => Boolean(pair));
}

function cookieHeader(jar: Map<string, string>) {
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

function mergeCookies(jar: Map<string, string>, response: Response) {
  for (const [name, value] of responseCookies(response)) {
    if (!value || value.toLowerCase() === 'delete') jar.delete(name);
    else jar.set(name, value);
  }
}

function decodeHtmlAttribute(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&#x3D;|&#61;/g, '=').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'");
}

function amazonLocationToken(html: string) {
  const raw = html.match(/data-a-modal\s*=\s*'([^']*get-rendered-address-selections[^']*)'/i)?.[1]
    ?? html.match(/data-a-modal\s*=\s*"([^"]*get-rendered-address-selections[^"]*)"/i)?.[1];
  if (!raw) return undefined;
  try {
    const modal = JSON.parse(decodeHtmlAttribute(raw)) as {ajaxHeaders?: {'anti-csrftoken-a2z'?: string}};
    return modal.ajaxHeaders?.['anti-csrftoken-a2z'];
  } catch {
    return undefined;
  }
}

/**
 * Amazon renders delivery, price and availability from the anonymous session's
 * delivery location. Set a deterministic US context before parsing instead of
 * letting an Uzbekistan IP select an ineligible international destination.
 * The cookie jar is request-scoped and never persisted or accepted from a user.
 */
// The anonymous session that already has the US delivery ZIP (Amazon's own cookies, no customer data), kept in this
// isolate for 15 minutes: the next Amazon item needs one page instead of page → address → page (~2 s less through
// the gateway). It is used only while the page it returns still names the ZIP; otherwise the full path runs again.
const amazonSessionMs = 15 * 60_000;
const amazonSessions = new Map<string, {cookies: Map<string, string>; until: number; route: string | null}>();
export function resetAmazonSession() { amazonSessions.clear(); }

async function readAmazonHtml(response: Response) {
  const html = await readBody(response, 'html');
  // Also Amazon's own "continue shopping" page (a button to /errors/validateCaptcha): never pressed, a wall.
  if (isMerchantChallengePage(html) || html.length < 20_000 && /action=["']\/errors(?:_page)?\/validateCaptcha["']/i.test(html)) {
    throw withDiagnostic(new ManualEntryFallbackError('Amazon показал экран проверки вместо карточки товара.', undefined, 'blocked'), responseDiagnostic(response, {vendor: 'Amazon'}));
  }
  return html;
}

async function requireAmazonRoute(response: Response, route: string | null) {
  if (response.headers.get('x-atlas-route') === route) return;
  await response.body?.cancel();
  throw withDiagnostic(new ManualEntryFallbackError('Маршрут Amazon изменился во время проверки адреса доставки.', undefined, 'network'), responseDiagnostic(response));
}

async function readAmazonWithSession(url: URL, location: AmazonLocation, signal: AbortSignal, fetcher: MerchantFetch) {
  const session = amazonSessions.get(location.host);
  if (!session || session.until < Date.now()) return undefined;
  const jar = new Map([...session.cookies, ...location.cookies]);
  const response = await merchantFetch(url, {redirect: 'manual', signal, headers: requestHeaders('html', cookieHeader(jar), amazonUserAgent)}, fetcher);
  if (response.status !== 200 || response.headers.get('x-atlas-route') !== session.route) {
    await response.body?.cancel();
    amazonSessions.delete(location.host);
    return undefined;
  }
  mergeCookies(jar, response);
  const html = await readAmazonHtml(response);
  if (!html.includes(location.zipCode)) { amazonSessions.delete(location.host); return undefined; }
  amazonSessions.set(location.host, {cookies: jar, until: session.until, route: session.route});
  return {text: html, url};
}

async function readAmazon(start: URL, location: AmazonLocation, signal: AbortSignal, fetcher: MerchantFetch = fetch, {productPage = false} = {}) {
  const reused = await readAmazonWithSession(start, location, signal, fetcher).catch(error => {
    amazonSessions.delete(location.host);
    if (error instanceof ManualEntryFallbackError && error.reason === 'blocked') throw error;
    return undefined;
  });
  if (reused) return reused;
  const jar = new Map<string, string>(location.cookies);
  let url = start;
  for (let i = 0; i < 4; i++) {
    for (const [name, value] of location.cookies) jar.set(name, value);
    const response = await merchantFetch(url, {redirect: 'manual', signal, headers: requestHeaders('html', cookieHeader(jar), amazonUserAgent)}, fetcher);
    mergeCookies(jar, response);
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get('location');
      await response.body?.cancel();
      if (!next || i === 3) throw new ManualEntryFallbackError('Amazon перенаправил запрос. Заполните данные вручную; адрес перенаправления не открывался.',undefined,'redirect');
      try { url = allowedUrl(new URL(next, url).href); }
      catch { throw new ManualEntryFallbackError('Amazon изменил адрес страницы. Заполните данные вручную; новый адрес не открывался.',undefined,'redirect'); }
      if (amazonLocationFor(url) !== location) throw new ManualEntryFallbackError('Amazon изменил регион. Заполните данные вручную; другой региональный адрес не открывался.',undefined,'redirect');
      if (productPage && isKnownNonProductImportUrl(url)) throw new ProductPageRequiredError();
      continue;
    }
    if (response.status === 404 || response.status === 410) {
      await response.body?.cancel();
      throw Error('Магазин сообщил, что карточка товара не найдена. Проверьте ссылку.');
    }
    const html = await readAmazonHtml(response);
    const token = amazonLocationToken(html);
    if (!token) throw withDiagnostic(new ManualEntryFallbackError('Amazon не показал выбор региона доставки.', undefined, 'incomplete'), responseDiagnostic(response));
    const route = response.headers.get('x-atlas-route');

    // Amazon's public location endpoint is the same action triggered by the
    // "Deliver to" dialog. It accepts an anonymous session; no account login
    // or customer cookies are involved.
    for (const [name, value] of location.cookies) jar.set(name, value);
    const origin = new URL(location.endpoint).origin;
    const locationResponse = await merchantFetch(location.endpoint, {
      method: 'POST', redirect: 'manual', signal,
      headers: {
        ...requestHeaders('json', cookieHeader(jar), amazonUserAgent),
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: origin,
        Referer: url.href,
        'anti-csrftoken-a2z': token,
      },
      body: new URLSearchParams(location.body),
    }, fetcher);
    await requireAmazonRoute(locationResponse, route);
    mergeCookies(jar, locationResponse);
    const locationText = await readBody(locationResponse, 'json');
    let locationData: {isValidAddress?: number; address?: {countryCode?: string; zipCode?: string}};
    try { locationData = JSON.parse(locationText) as typeof locationData; }
    catch { throw new ManualEntryFallbackError(undefined, undefined, 'response'); }
    if (locationData.isValidAddress !== 1 || locationData.address?.countryCode !== location.countryCode || locationData.address.zipCode !== location.zipCode)
      throw new ManualEntryFallbackError(undefined, undefined, 'response');

    for (const [name, value] of location.cookies) jar.set(name, value);
    const refreshed = await merchantFetch(url, {redirect: 'manual', signal, headers: requestHeaders('html', cookieHeader(jar), amazonUserAgent)}, fetcher);
    await requireAmazonRoute(refreshed, route);
    mergeCookies(jar, refreshed);
    if (refreshed.status >= 300 && refreshed.status < 400) throw new ManualEntryFallbackError('Amazon изменил адрес карточки после выбора региона. Заполните данные вручную; новый адрес не открывался.',undefined,'redirect');
    const refreshedHtml = await readAmazonHtml(refreshed);
    if (refreshedHtml.includes(location.zipCode)) amazonSessions.set(location.host, {cookies: new Map(jar), until: Date.now() + amazonSessionMs, route});
    // Location validation is already done by verifying the locationData response
    // from the address-change endpoint above. The HTML representation of the ZIP
    // may change or be hidden behind JS.
    return {text: refreshedHtml, url};
  }
  throw Error('Не удалось проверить регион Amazon.');
}

// Akamai's sensor-only interstitial (same pattern as the proxy's): a few KB, its challenge
// container or one obfuscated same-site script `/a/b/c/d?v=<uuid>`, and no product.
const akamaiInterstitial = /sec-if-cpt|_sec\/cp_challenge|sec-container|<script\b[^>]*\bsrc=["']\/(?:[\w-]+\/){3,}[\w-]+\?v=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}["']/i;

/**
 * Bot-management interstitials answer with HTTP 200 and a tiny page instead of
 * the product. Name the wall so the operator knows the link itself is fine.
 */
export function detectBotChallenge(html: string) {
  const head = html.slice(0, 60000);
  // A page that still carries its Product JSON-LD was served: vendor scripts and form reCAPTCHA on it are not a wall.
  if (/"@type"\s*:\s*"Product"/i.test(html)) return undefined;
  if (/bm-verify|_sec\/verify|akam-logo|ak_bmsc_challenge|<title>\s*Access Denied\s*<\/title>/i.test(head)) return 'Akamai';
  if (html.length < 12_000 && akamaiInterstitial.test(head)) return 'Akamai';
  // Walmart's served product pages carry PerimeterX's config (`_pxAppId`); only its captcha, or those markers on a small page, are a wall.
  if (/px-captcha/i.test(head) || html.length < 60_000 && /_pxhd|_pxAppId|PerimeterX|window\._pxUuid/i.test(head)) return 'PerimeterX';
  if (/cf-chl|cf_chl_opt|<title>\s*Just a moment/i.test(head)) return 'Cloudflare';
  if (/distil_r_captcha|datadome|dd\.captcha|geo\.captcha-delivery\.com/i.test(head)) return 'DataDome';
  const visibleHead = head.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/g?recaptcha/gi, '');
  if (/captcha|verify you are human|pardon our interruption|robot check|are you a human/i.test(visibleHead)) return 'CAPTCHA';
  if (html.length < 20000 && /<title>\s*Too many requests\s*<\/title>/i.test(head)) return 'лимит запросов';
  return undefined;
}

function botChallengeError(kind: string) {
  return new ManualEntryFallbackError(`Магазин закрыл страницу антибот-проверкой (${kind}) и не отдал данные товара. Ссылка верна; заполните и подтвердите цену, валюту и вариант вручную или повторите позже.`, undefined, 'blocked');
}

/** The egress proxy marks a direct retry so the import can warn about regional pricing. */
function directEgress(response: Response) {
  return response.headers.get('x-atlas-egress') === 'direct';
}
const directEgressWarning = 'Данные получены без US-прокси: цена и валюта могут соответствовать другому региону — проверьте их.';

async function readPublic(start: URL, signal: AbortSignal, format: 'html' | 'json', options: PublicRequestOptions = {}, fetcher: MerchantFetch = fetch) {
  let url = start;
  for (let i = 0; i < 4; i++) {
    const response = await merchantFetch(url, {redirect: 'manual', signal, headers: requestHeaders(format, undefined, options.userAgent, options.referer, options)}, fetcher);
    if (response.status === 404 || response.status === 410) {
      await response.body?.cancel();
      throw Error('Магазин сообщил, что карточка товара не найдена. Проверьте ссылку.');
    }
    if (response.status === 401 || response.status === 403 || response.status === 429 || response.status >= 500) {
      await response.body?.cancel();
      throw withDiagnostic(new ManualEntryFallbackError(undefined, undefined, response.status>=500?'upstream':'blocked'), responseDiagnostic(response));
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location || i === 3) throw withDiagnostic(new ManualEntryFallbackError('Магазин перенаправил запрос. Заполните данные вручную; адрес перенаправления не открывался.',undefined,'redirect'), responseDiagnostic(response));
      try { url = allowedUrl(new URL(location, url).href); }
      catch { throw new ManualEntryFallbackError('Магазин перенаправил запрос за пределы разрешённых страниц. Заполните данные вручную; новый адрес не открывался.',undefined,'redirect'); }
      // Walmart and others answer a bot with a same-site redirect to their block page.
      if (format === 'html' && /^\/(?:blocked|captcha|challenge)\b/i.test(url.pathname)) throw withDiagnostic(new ManualEntryFallbackError(undefined, undefined, 'blocked'), responseDiagnostic(response, {vendor: 'redirect-wall'}));
      if (format === 'html' && !sameMerchantRedirect(start, url)) throw new ManualEntryFallbackError('Магазин изменил витрину или регион. Проверьте ссылку и заполните данные вручную; другой адрес не открывался.', undefined, 'redirect');
      if (format === 'json' && url.origin !== start.origin && !options.allowedOrigins?.includes(url.origin)) throw new ManualEntryFallbackError('Магазин изменил регион API. Заполните данные вручную; новый адрес не открывался.',undefined,'redirect');
      if (options.productPage && isKnownNonProductImportUrl(url)) throw new ProductPageRequiredError();
      continue;
    }
    const direct = directEgress(response);
    const text = await readBody(response, format);
    if (format === 'html') {
      const challenge = detectBotChallenge(text);
      if (challenge) throw withDiagnostic(botChallengeError(challenge), responseDiagnostic(response, {vendor: challenge}));
    }
    return {text, url, direct, diagnostic: responseDiagnostic(response)};
  }
  throw Error('Не удалось загрузить товар.');
}

/** Zara's product page answers `?ajax=true` with the view payload (and `clientAppConfig`) the HTML would embed. */
function zaraPayloadUrl(url: URL) {
  if (!/(^|\.)zara\.com$/i.test(url.hostname) || !/-p\d{8}\.html$/i.test(url.pathname)) return undefined;
  const ajax = new URL(url.href);
  ajax.searchParams.set('ajax', 'true');
  return ajax;
}

/** The two objects the Zara page assigns, so the existing Zara parser reads them exactly as on the page. */
function zaraDocument(payload: unknown) {
  const view = payload && typeof payload === 'object' ? payload as Record<string, unknown> : undefined;
  const config = view?.clientAppConfig;
  if (!view?.product || !config || typeof config !== 'object') return undefined;
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
  return `<script>window.zara.appConfig = ${json(config)};window.zara.viewPayload = ${json({product: view.product})};</script>`;
}

function withEgressWarning<T extends Extracted>(extracted: T, direct: boolean | undefined): T {
  return direct ? {...extracted, warnings: [...(extracted.warnings ?? []), directEgressWarning]} : extracted;
}

export const manualEntryStoreMessage = 'Этот магазин не отдаёт данные товара автоматически. Откройте товар на сайте магазина и впишите название, цену, вариант и доставку сами — оператор Atlas сверит их перед выкупом.';

async function fetchProductOnce(value: string, fetcher: MerchantFetch = fetch) {
  const manualUrl = validateManualSourceUrl(value);
  if (!isSupportedStoreHost(manualUrl.hostname)) {
    const partial: Extracted = {sourceUrl: manualUrl.href, brand: manualUrl.hostname.replace(/^www\./, ''), warnings: []};
    throw new ManualEntryFallbackError('Автоматическая загрузка этого магазина недоступна. Заполните данные товара вручную; сервер не обращается к этому магазину.', partial);
  }
  const url = allowedUrl(manualUrl.href);
  // A store that blocks every route is not asked at all: no request, no wait, straight to the customer's own entry.
  if (isManualEntryStoreHost(url.hostname)) throw new ManualEntryFallbackError(manualEntryStoreMessage, {sourceUrl: url.href, brand: url.hostname.replace(/^(?:www2?|shop)\./, ''), warnings: []}, 'manual');
  // Walmart: the store page comes first (the Tashkent gateway's Chrome reads it in a few seconds, at no cost);
  // Bright Data is paid and only steps in when the page path fails, or while a collection it started still runs.
  if (await brightDataRunning(url, fetcher)) {
    const collected = await brightDataProduct(url, fetcher);
    if (collected) return collected;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  // Why the official eBay path did not answer; carried into the manual-review draft so the operator sees it.
  let ebayApiNote: string | undefined;
  try {
    if (isEbayStoreHost(url.hostname)) {
      const config = fetcher.ebayBrowseConfig?.();
      if (!config?.clientId?.trim() || !config.clientSecret || !config.environment) {
        console.warn('[eBay import] stage=configuration status=missing');
        ebayApiNote = 'eBay Browse API не настроен на сервере (EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_ENV).';
      } else if (!/^\/itm\//i.test(url.pathname) || !/^\d{8,15}$/.test(url.pathname.split('/').filter(Boolean).at(-1) ?? '')) {
        ebayApiNote = 'Для eBay нужна ссылка на объявление вида ebay.com/itm/<номер>; страницы поиска, магазинов и категорий не импортируются.';
      } else {
        try {
          const ebayProduct = await fetchEbayProduct(url.href, config, fetcher, controller.signal);
          if (ebayProduct) return finalizeExtraction(ebayProduct, url.href);
          ebayApiNote = 'Площадка eBay этого домена не поддерживается Browse API Atlas.';
        } catch (error) {
          if (error instanceof EbayBrowseApiError || error instanceof EbayListingUnavailableError || error instanceof EbayManualReviewError) {
            console.warn(`[eBay import] stage=${error.stage} status=${error.status ?? 'network'}${error instanceof EbayBrowseApiError && error.errorId ? ` errorId=${error.errorId}` : ''}`);
          }
          if (error instanceof EbayBrowseApiError) ebayApiNote = error.describe();
          else if (error instanceof Error && error.name === 'AbortError') ebayApiNote = 'eBay Browse API не ответил вовремя.';
          if (error instanceof EbayListingUnavailableError || error instanceof ManualEntryFallbackError) throw error;
          if (error instanceof EbayManualReviewError) {
            throw new ManualEntryFallbackError(error.message, {
              sourceUrl: url.href,
              brand: 'eBay',
              warnings: [],
            }, 'incomplete');
          }
          // An unavailable/unauthorized API should not strand existing links:
          // continue through the current exact-page parser and manual fallback.
        }
      }
    }
    const adidas = adidasProductApiUrls(url);
    if (adidas) {
      // Adidas treats Chromium client hints and X-Requested-With as bot signals
      // and answers with a 429 challenge. Keep this public request minimal;
      // it still carries the exact product-page referrer but no session data.
      const adidasRequest = {
        referer: url.href,
        userAgent: adidasUserAgent,
        clientHints: false,
        allowedOrigins: ['https://www.adidas.com', 'https://adidas.com'],
      };
      // The PLP JSON includes the canonical card, price, gallery and size
      // matrix, so a product endpoint rate limit does not make an otherwise
      // complete public listing unusable. Both are asked at once (www first,
      // then the apex route for each); neither waits for the other.
      const firstAnswer = async (endpoints: URL[]) => {
        let error: unknown;
        for (const endpoint of endpoints) {
          try { return {response: await readPublic(endpoint, controller.signal, 'json', adidasRequest, fetcher)}; }
          catch (failure) { error = failure; if (controller.signal.aborted) break; }
        }
        return {error};
      };
      const [listingResult, productResult] = await Promise.allSettled([firstAnswer([adidas.listing, adidas.fallbackListing]), firstAnswer([adidas.product, adidas.fallbackProduct])]);
      const productError = productResult.status === 'fulfilled' ? productResult.value.error : productResult.reason;
      if (controller.signal.aborted) throw productError instanceof Error && productError.name === 'AbortError' ? productError : new DOMException('Timed out', 'AbortError');
      const listingResponse = listingResult.status === 'fulfilled' ? listingResult.value.response : undefined;
      const productResponse = productResult.status === 'fulfilled' ? productResult.value.response : undefined;
      let productData: unknown, listingData: unknown;
      try { listingData = listingResponse ? JSON.parse(listingResponse.text) : undefined; }
      catch { /* The exact product endpoint may still provide usable data. */ }
      try { productData = productResponse ? JSON.parse(productResponse.text) : undefined; }
      catch { /* Fall back to the matching listing record, then manual entry. */ }
      if (!productData && listingData && typeof listingData === 'object') {
        const items = (listingData as {raw?: {itemList?: {items?: unknown[]}}}).raw?.itemList?.items;
        const id = url.pathname.split('/').filter(Boolean).at(-1)?.replace(/\.html$/i, '');
        const item = Array.isArray(items) ? items.find(value => value && typeof value === 'object' && String((value as Record<string, unknown>).productId ?? '') === id) as Record<string, unknown> | undefined : undefined;
        if (item) {
          productData = {id, name: item.displayName ?? item.altText, category: item.category, price: item.price, salePrice: item.salePrice, orderable: item.orderable, image: item.image, secondImage: item.secondImage, images: item.images};
        }
      }
      if (!productData) {
        // API blocks, challenges and malformed JSON are temporary import
        // failures, not proof that the link points to a different product.
        // Preserve the manual form while the cart flow continues to require a
        // fresh, verified price, currency and selected option.
        const adidasTimeout = productError instanceof Error && (productError.name === 'AbortError' || productError.name === 'TimeoutError');
        throw new ManualEntryFallbackError(adidasTimeout
          ? 'Adidas не ответил вовремя. Данные можно заполнить вручную; Atlas должен подтвердить цену, валюту и выбранный вариант перед добавлением.'
          : undefined, undefined, adidasTimeout ? 'timeout' : productError instanceof ManualEntryFallbackError ? productError.reason : 'response');
      }
      // The model's other colours, each from its own public product record (the listing names them; at most 11, in
      // parallel, 4 s each). A colour that does not answer is simply left out.
      const articleId = String((productData as Record<string, unknown>).id ?? '');
      const colours = adidasListingFamily(listingData, articleId).family?.colorVariations;
      const siblingIds = Array.isArray(colours) ? [...new Set(colours.map(String))].filter(value => value !== articleId && /^[A-Z0-9]{4,12}$/i.test(value)).slice(0, 11) : [];
      const siblings = (await Promise.allSettled(siblingIds.map(async sibling => {
        const endpoint = new URL(adidas.product.href.replace(/\/product\/[^/?]+/, `/product/${encodeURIComponent(sibling)}`));
        const response = await readPublic(endpoint, AbortSignal.any([controller.signal, AbortSignal.timeout(4_000)]), 'json', adidasRequest, fetcher);
        return JSON.parse(response.text) as unknown;
      }))).flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      const extracted = extractAdidasProduct(productData, listingData, url.href, siblings);
      if (!extracted) { const e = new Error('Adidas не вернул карточку товара. Проверьте ссылку и повторите проверку.'); e.name = 'AbortError'; throw e; }
      return finalizeExtraction(extracted,url.href);
    }
    const victoriasSecret = victoriasSecretRequest(url);
    if (victoriasSecret) {
      // The storefront page is an empty shell; its own public product document carries colour, sizes, prices and stock.
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
        const payload = await readPublic(victoriasSecret.api, signal, 'json', {referer: url.href}, fetcher);
        const extracted = extractVictoriasSecret(JSON.parse(payload.text), url.href, victoriasSecret);
        if (extracted) return finalizeExtraction(withEgressWarning(extracted, payload.direct), url.href);
      } catch (error) {
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
        if (error instanceof ManualEntryFallbackError && error.reason === 'blocked') throw error;
        // Otherwise the page shell still yields the title for a manual-review draft.
      }
    }
    const target = targetRequest(url);
    if (target) {
      // The page draws price and options in the browser from Target's own public product service.
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
        const payload = await readPublic(target.api, signal, 'json', {referer: url.href,minimalApi:true}, fetcher);
        const extracted = extractTarget(JSON.parse(payload.text), url.href, target.tcin, {safeImage, inferCategory: inferProductCategory, declarationFor});
        if (extracted) return finalizeExtraction(withEgressWarning(extracted, payload.direct), url.href);
      } catch (error) {
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
        if (error instanceof ManualEntryFallbackError && error.reason === 'blocked') throw error;
        if (error instanceof Error && /не найдена/.test(error.message)) throw error;
      }
    }
    const hm = hmRequest(url);
    if (hm) {
      // The page is behind Akamai (only the gateway's Chrome reads it, slowly); H&M's own search service answers the
      // same public data — colours, sizes, stock, prices — in one request, with or without the gateway computer.
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)]);
        const payload = await readPublic(hm.api, signal, 'json', {referer: url.href, minimalApi: true}, fetcher);
        const extracted = extractHm(JSON.parse(payload.text), url.href, hm, {safeImage, inferCategory: inferProductCategory, declarationFor});
        if (extracted) return finalizeExtraction(extracted, url.href);
      } catch {
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
        // The product page (through the gateway) remains the second path.
      }
    }
    const uniqlo = uniqloRequest(url);
    if (uniqlo) {
      // UNIQLO Japan: the 1.2 MB page is a shell (fetch answered, then the gateway timed out, 30.11.2026); the store's own
      // public commerce API gives every colour/size with its yen price, and their stock, in two small requests.
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)]);
        const [product, stock] = await Promise.allSettled([
          readPublic(uniqlo.product, signal, 'json', {referer: url.href, minimalApi: true}, fetcher),
          readPublic(uniqlo.stock, signal, 'json', {referer: url.href, minimalApi: true}, fetcher),
        ]);
        if (product.status === 'fulfilled') {
          let stockData: unknown;
          try { stockData = stock.status === 'fulfilled' ? JSON.parse(stock.value.text) : undefined; } catch { /* sizes stay without stock */ }
          const extracted = extractUniqlo(JSON.parse(product.value.text), stockData, url.href, uniqlo, {safeImage, inferCategory: inferProductCategory, declarationFor});
          if (extracted) return finalizeExtraction(withEgressWarning(extracted, product.value.direct), url.href);
        }
      } catch {
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
        // The product page remains the second path.
      }
    }
    const zara = zaraPayloadUrl(url);
    if (zara) {
      // The HTML sits behind Akamai; the same page answers `?ajax=true` with the view payload it would embed.
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
        const payload = await readPublic(zara, signal, 'json', {referer: url.href}, fetcher);
        const document = zaraDocument(JSON.parse(payload.text));
        if (document) return finalizeExtraction(withEgressWarning(applyMerchantProfile(extractProduct(document, url.href), url.href), payload.direct), url.href);
      } catch (error) {
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
        // A removed product is definitive; anything else falls through to the page itself.
        if (error instanceof Error && /не найдена/.test(error.message)) throw error;
      }
    }
    const endpoints = shopifyEndpoints(url);
    if (endpoints) {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6500)]);
        const [product, currency] = await Promise.all([
          readPublic(endpoints.product, signal, 'json', {}, fetcher), readPublic(endpoints.currency, signal, 'json', {}, fetcher),
        ]);
        const extracted = withEgressWarning(extractShopify(JSON.parse(product.text), JSON.parse(currency.text), url.href), product.direct || currency.direct);
        return finalizeExtraction(extracted,url.href);
      } catch {
        // The ordinary product page remains usable if a merchant disables Ajax.
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
      }
    }
    const amazonLocation = amazonLocationFor(url);
    const page: {text: string; url: URL; direct?: boolean; diagnostic?: ImportDiagnostic} = amazonLocation
      ? await readAmazon(url, amazonLocation, controller.signal, fetcher, {productPage: true})
      : await readPublic(url, controller.signal, 'html', {productPage: true}, fetcher);
    if (/\/products\//.test(url.pathname) && !/\/products\//.test(page.url.pathname)) throw Error('Магазин убрал карточку товара. Укажите другую ссылку.');
    const challenge = detectBotChallenge(page.text);
    if (challenge) throw withDiagnostic(botChallengeError(challenge), {...page.diagnostic, vendor: challenge});
    if (isMerchantChallengePage(page.text))
      throw withDiagnostic(new ManualEntryFallbackError('Магазин ограничил автоматическую загрузку. Заполните и подтвердите данные товара вручную.',undefined,'blocked'), {...page.diagnostic, vendor: 'interstitial'});
    let extracted:Extracted;
    try {
      extracted = applyMerchantProfile(extractProduct(page.text, page.url.href), page.url.href);
    } catch (error) {
      if (error instanceof ProductPageRequiredError || error instanceof ManualEntryFallbackError || error instanceof Error && error.name === 'AbortError') throw error;
      const isEbay=/^ebay\./i.test(page.url.hostname);
      console.warn('[import-parse] ' + JSON.stringify({host: page.url.hostname, error: error instanceof Error ? error.name + ': ' + error.message.slice(0, 120) : String(error).slice(0, 120)}));
      throw withDiagnostic(new ManualEntryFallbackError(isEbay
        ? 'eBay не предоставил данные объявления в доступном формате. Проверьте и подтвердите цену и вариант вручную.'
        : 'Страница магазина не предоставила данные товара в доступном формате. Проверьте и подтвердите цену и вариант вручную.', pagePartial(page.text, page.url.href), 'parse'),
        {...page.diagnostic, note: 'ошибка разбора: ' + (error instanceof Error ? `${error.name}: ${error.message.slice(0, 80)}` : 'неизвестно')});
    }
    if (isNewBalanceHost(page.url.hostname)) {
      const modelUrl = extracted.variantScope === 'group' ? undefined : newBalanceModelUrl(page.text, page.url);
      let model: Extracted | undefined;
      if (modelUrl) {
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
          const companion = await readPublic(modelUrl, signal, 'html', {}, fetcher);
          if (companion.url.href === modelUrl.href) model = extractProduct(companion.text, modelUrl.href);
        } catch { /* The size page remains useful when its model is unavailable. */ }
      }
      extracted = completeNewBalanceProduct(extracted, model);
    }
    // A supported store on Shopify outside shopifyStoreRoots: when the page itself gave no price or no options, its
    // public /products/<handle>.js (one more request on the same route) carries both, in the page's Shopify currency.
    const pageShopify = !endpoints && /\/products\//.test(page.url.pathname) && isShopifyStorefrontPage(page.text) ? shopifyProductEndpoints(page.url) : undefined;
    const pageCurrency = pageShopify && (!quoted(extracted) || !extracted.variants?.length) ? shopifyPageCurrency(page.text) : undefined;
    if (pageShopify && pageCurrency) {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]);
        const product = await readPublic(pageShopify.product, signal, 'json', {}, fetcher);
        const siteName = page.text.match(/<meta[^>]*property\s*=\s*["']og:site_name["'][^>]*content\s*=\s*["']([^"']{1,80})["']/i)?.[1];
        const shopify = extractShopify(JSON.parse(product.text), {currency: pageCurrency}, page.url.href, {anyStore: true, siteName, shopHandle: shopifyShopHandle(page.text)});
        if (quoted(shopify)) extracted = {...shopify, ...(extracted.boxedWeight !== undefined ? {boxedWeight: extracted.boxedWeight, weightKind: extracted.weightKind} : {}), method: 'Shopify public product JSON'};
      } catch {
        // The page's own data stays; a store that hides the Ajax endpoint is no different from before.
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
      }
    }
    const pumaId = pumaProductId(page.url);
    if (pumaId && extracted.method === 'PUMA public product data') {
      // The sizes and their stock come from PUMA's own GraphQL after a guest sign-in; without them the colours stay.
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)]);
        const post = async (body: string, token?: string) => {
          const response = await merchantFetch(PUMA_GRAPHQL, {method: 'POST', redirect: 'manual', signal, headers: pumaHeaders(token), body}, fetcher);
          if (!response.ok) { await response.body?.cancel(); return undefined; }
          return JSON.parse(await readBody(response, 'json')) as unknown;
        };
        const token = pumaGuestToken(await post(pumaGuestLogonBody()));
        if (token) extracted = applyPumaSizes(extracted, await post(pumaSizesBody(pumaId), token), pumaId);
      } catch {
        if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
      }
    }
    if (isUltaExtraction(extracted)) {
      // Ulta prices only the selected shade or size; every other option is read from its own ?sku= page, briefly.
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(7_000)]);
      extracted = await fillUltaVariantPrices(extracted, async optionUrl => {
        if (signal.aborted) return;
        const option = await readPublic(allowedUrl(optionUrl), signal, 'html', {}, fetcher);
        return detectBotChallenge(option.text) || isMerchantChallengePage(option.text) ? undefined : extractProduct(option.text, option.url.href);
      });
    }
    return finalizeExtraction(withEgressWarning(extracted, page.direct),page.url.href);
  } catch(error) {
    if (error instanceof ProductPageRequiredError) throw error;
    const casioModel = casioUkWatchModel(url);
    if (casioModel && (error instanceof ManualEntryFallbackError && !error.partial || error instanceof Error && error.name === 'AbortError')) {
      // The model comes from the product link. Price, stock and the photo still need the storefront.
      const partial: Extracted = {
        sourceUrl: url.href, title: 'CASIO ' + casioModel, brand: 'CASIO', country: 'Великобритания',
        category: 'Аксессуары', warnings: [],
      };
      const fallback = error instanceof ManualEntryFallbackError ? error : undefined;
      throw withDiagnostic(new ManualEntryFallbackError(fallback?.message, partial, fallback?.reason ?? 'timeout'), {...fallback?.diagnostic});
    }
    // eBay blocks or reshapes public listing responses often. Keep those links
    // in the manual-confirmation flow instead of stranding the customer on a
    // hard import error. A confirmed 404/410 is still definitive and must not
    // be converted into an orderable fallback.
    if (isEbayStoreHost(url.hostname)) {
      if (error instanceof EbayListingUnavailableError) throw error;
      if (error instanceof Error && /карточка товара не найдена/i.test(error.message)) throw error;
      if (error instanceof ManualEntryFallbackError && error.partial && !ebayApiNote) throw error;
      const pageMessage = error instanceof ManualEntryFallbackError
        ? error.message
        : 'eBay не предоставил данные объявления. Заполните и подтвердите цену, валюту и вариант вручную.';
      // The public page is a bot wall for servers; the API note is what the operator can act on.
      const message = ebayApiNote
        ? `${ebayApiNote} Публичная страница eBay тоже не отдала данные (${error instanceof ManualEntryFallbackError ? error.reason : 'ошибка'}). Проверьте объявление и заполните цену, валюту и вариант вручную.`
        : pageMessage;
      throw new ManualEntryFallbackError(message, {
        ...(error instanceof ManualEntryFallbackError ? error.partial : undefined),
        sourceUrl: url.href,
        brand: 'eBay',
        warnings: [],
      }, error instanceof ManualEntryFallbackError ? error.reason : error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'unknown');
    }
    // The Walmart page did not answer (the gateway computer is off, a wall, a timeout): Bright Data on its own budget.
    if (brightDataTarget(url) && (error instanceof ManualEntryFallbackError && error.reason !== 'pending' || error instanceof Error && error.name === 'AbortError')) {
      clearTimeout(timer);
      const collected = await brightDataProduct(url, fetcher);
      if (collected) return collected;
    }
    throw error;
  } finally {clearTimeout(timer);}
}

/** What a store page shows even when its product data cannot be read: its title and main photo, for the manual form. */
export function pagePartial(html: string, sourceUrl: string): Extracted {
  const meta = (name: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)\\s*=\\s*["']${name}["'][^>]*content\\s*=\\s*["']([^"']{1,300})["']`, 'i'))?.[1]
    ?? html.match(new RegExp(`<meta[^>]+content\\s*=\\s*["']([^"']{1,300})["'][^>]*(?:property|name)\\s*=\\s*["']${name}["']`, 'i'))?.[1];
  const decode = (value?: string) => value?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  const title = decode(meta('og:title') ?? html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1])?.slice(0, 200);
  const image = safeImage(decode(meta('og:image')), sourceUrl);
  return {...linkPartial(sourceUrl), ...(title && !/^(?:access denied|just a moment|robot check|amazon\.com)$/i.test(title) ? {title} : {}), ...(image ? {image, images: [image]} : {})};
}

/**
 * What the product link itself says, for a manual form that is not blank: the store's brand and, when the link carries
 * the product's name as words (most stores' slugs: /products/wide-leg-trousers, /Sony-WH-1000XM5/dp/…), that name.
 * The customer sees and corrects it; nothing here is a price or an option.
 */
export function linkPartial(value: string): Extracted {
  let url: URL;
  try { url = new URL(value); } catch { return {sourceUrl: value, warnings: []}; }
  const profile = merchantProfileForUrl(url);
  // Every Amazon storefront shares the amazon.com profile; amazon.de is not "Amazon US".
  const otherAmazon = /^(?:www\.)?amazon\./i.test(url.hostname) && !isAmazonUsUrl(url);
  const brand = otherAmazon ? 'Amazon' : profile?.defaultBrand ?? profile?.name ?? url.hostname.replace(/^(?:www2?|shop|us|m)\./, '');
  let best = '';
  for (const raw of url.pathname.split('/')) {
    let segment = raw;
    try { segment = decodeURIComponent(raw); } catch { /* keep the raw segment */ }
    segment = segment.replace(/\.(?:html?|aspx|php|p)$/i, '');
    const words = segment.split(/[-_+\s]+/).filter(Boolean);
    // Two real words at least (a locale such as en_us is not a name), and mostly words rather than codes.
    const lettered = words.filter(word => /\p{L}{2,}/u.test(word));
    if (words.filter(word => /\p{L}{3,}/u.test(word)).length >= 2 && lettered.length * 2 >= words.length && segment.length > best.length) best = words.join(' ');
  }
  const title = best ? (best.charAt(0).toUpperCase() + best.slice(1)).slice(0, 160) : undefined;
  return {sourceUrl: url.href, brand, ...(title ? {title} : {}), warnings: title ? ['Название взято из ссылки — проверьте его по странице магазина.'] : []};
}

/** The failure with a prefilled partial; a timeout of the whole import becomes a manual-form fallback too. */
function withLinkPartial(error: unknown, value: string): unknown {
  const timedOut = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
  if (!(error instanceof ManualEntryFallbackError) && !timedOut) return error;
  const current = error instanceof ManualEntryFallbackError ? error : undefined;
  if (current?.partial?.title) return error;
  const fromLink = linkPartial(value);
  const partial: Extracted = {...fromLink, ...current?.partial, title: current?.partial?.title ?? fromLink.title, brand: current?.partial?.brand ?? fromLink.brand, warnings: [...(current?.partial?.warnings ?? []), ...fromLink.warnings]};
  const next = new ManualEntryFallbackError(current?.message ?? 'Магазин не ответил вовремя. Заполните и подтвердите цену, валюту и вариант вручную; Atlas сверит их, когда магазин ответит.', partial, current?.reason ?? 'timeout');
  next.diagnostic = current?.diagnostic;
  next.retryAfterMs = current?.retryAfterMs;
  return next;
}

/** One automatic retry for transient transport failures, within a shared budget.
 * A challenge, unsafe redirect, incomplete quote or definite missing listing is
 * not retried. Every attempt retains the ordinary allowlist/body/timeout gates. */
export async function fetchProduct(value: string, fetcher: MerchantFetch = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 24_000);
  const boundedFetch: MerchantFetch = Object.assign(async (input: string | URL, init?: RequestInit) => fetcher(input, {
    ...init,
    signal: init?.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal,
  }), {ebayBrowseConfig: fetcher.ebayBrowseConfig, brightData: fetcher.brightData});
  try {
    for (let attempt = 0; ; attempt++) {
      try { return await fetchProductOnce(value, boundedFetch); }
      catch (error) {
        const transient = error instanceof ManualEntryFallbackError && ['network', 'upstream', 'timeout'].includes(error.reason)
          || error instanceof Error && error.name === 'AbortError';
        if (attempt === 1 || !transient || controller.signal.aborted) {
          // One line per failed import: which store, why, and what the egress engines saw.
          const prefilled = withLinkPartial(error, value);
          if (prefilled instanceof ManualEntryFallbackError) console.warn('[import-fallback] ' + JSON.stringify({host: hostOf(value), reason: prefilled.reason, ...prefilled.diagnostic}));
          throw prefilled;
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }
  } finally { clearTimeout(timer); }
}

/** The largest page the customer's device may hand over (characters of HTML; Lululemon's page is ~2 MB). */
export const maxDevicePageChars = 3_000_000;
export const devicePageWarning = 'Страница прочитана на вашем устройстве, Atlas её не проверял: сверьте цену и вариант со страницей магазина. Оператор Atlas сверит их перед выкупом.';

/**
 * A product page the customer's own device read (the app's native HTTP from the phone, or the desktop bookmarklet
 * on the store page), for stores whose bot walls refuse every server address (30.11.2026). The HTML is untrusted:
 * only this extractor reads it, on the server, with the same allowlist and product-page rules as a live import.
 * The answer is never a verified quote and is never cached: it always comes back as a manual-entry fallback whose
 * partial prefills the form the customer confirms (the "сверил со страницей магазина" checkbox), and the operator
 * compares the line with the store before buying, as for any hand-confirmed line.
 */
export type DevicePageResult = {
  /** 'device' — read: a prefill to confirm, never a quote; 'manual' — a store Atlas never reads; 'blocked' — the device
   *  got the wall too; 'response' — nothing usable was sent. */
  kind: 'device' | 'manual' | 'blocked' | 'response';
  partial: Extracted;
  message: string;
  vendor?: string;
};
export function extractDevicePage(value: string, html: string): DevicePageResult {
  const url = allowedUrl(value);
  const bare: Extracted = {sourceUrl: url.href, brand: url.hostname.replace(/^(?:www2?|shop|us)\./, ''), warnings: []};
  if (isManualEntryStoreHost(url.hostname)) return {kind: 'manual', partial: bare, message: manualEntryStoreMessage};
  if (isKnownNonProductImportUrl(url)) throw new ProductPageRequiredError();
  const fallback = new ManualEntryFallbackError().message;
  if (typeof html !== 'string' || !html.trim() || html.length > maxDevicePageChars) return {kind: 'response', partial: bare, message: fallback};
  const wall = detectBotChallenge(html) ?? (isMerchantChallengePage(html) ? 'CAPTCHA' : undefined);
  if (wall) return {kind: 'blocked', partial: bare, message: fallback, vendor: wall};
  let extracted: Extracted = applyMerchantProfile(extractProduct(html, url.href), url.href);
  try { extracted = finalizeExtraction(extracted, url.href); }
  catch (error) { if (!(error instanceof ManualEntryFallbackError)) throw error; extracted = error.partial ?? extracted; }
  const partial: Extracted = {...extracted, sourceUrl: url.href, warnings: [devicePageWarning, ...(extracted.warnings ?? []).filter(item => item !== devicePageWarning)]};
  return {kind: 'device', partial, message: devicePageWarning};
}

export async function fetchCollectionLinks(value:string, fetcher:MerchantFetch = fetch){
  const start=allowedUrl(value),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    const amazonLocation=amazonLocationFor(start);
    const page=amazonLocation ? await readAmazon(start,amazonLocation,controller.signal,fetcher) : await readPublic(start,controller.signal,'html',{},fetcher);
    if(isMerchantChallengePage(page.text))throw new ManualEntryFallbackError('Магазин ограничил доступ к подборке. Вставьте ссылки на товары.',undefined,'blocked');
    const links=new Set<string>();
    for(const match of page.text.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)){
      try{const candidate=allowedUrl(new URL(match[1].replace(/&amp;/g,'&'),page.url).href);
        if (/[{}<>]|\$\{|\[\[/.test(decodeURIComponent(candidate.href))) continue;
        if(candidate.origin!==page.url.origin||!isMerchantProductUrl(candidate))continue;
        candidate.hash='';for(const key of [...candidate.searchParams.keys()])if(/^(utm_.+|_pos|_sid|_ss)$/i.test(key))candidate.searchParams.delete(key);
        links.add(candidate.href);if(links.size===10)break;
      }catch{}
    }
    if(!links.size)throw Error('Ссылки на товары не найдены. Вставьте прямые ссылки на карточки.');
    return [...links];
  }finally{clearTimeout(timer)}
}
