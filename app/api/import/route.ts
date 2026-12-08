import { z } from 'zod';
import { describeImportDiagnostic, fetchProduct, isAmazonUsUrl, ManualEntryFallbackError, UnsupportedStoreError } from '@/lib/importer/fetch';
import { isBrowserStoreHost, isManualEntryStoreHost, isSupportedStoreHost } from '@/lib/importer/stores';
import { merchantRequest } from '@/lib/importer/worker-fetch';
import { canonicalProductUrl, isKnownNonProductImportUrl, ProductPageRequiredError } from '@/lib/importer/source-identity';
import { isConfirmedEbaySoldOut } from '@/lib/importer/ebay';
import { expandShortLink, isShortLink, normalizeImportLink } from '@/lib/importer/short-links';
import { createImportFlights, freshRetryGapMs } from '@/lib/importer/import-flight';
import { parseImportSnapshot } from '@/lib/importer/import-snapshot';
import { dedupeSafeImages } from '@/lib/importer/extract';
import { database, deferBackground, sameOrigin, json, failure, HttpError, requestJson } from '@/lib/market/server';
import { currentUser } from '@/lib/auth/server';
import { importRateBuckets } from '@/lib/market/import-preview';
import { apiErrorMessage, importManualEntryMessage, importManualStoreMessage, importPendingMessage, importProductPageRequired, requestLocale, serverError } from '@/lib/market/i18n';
import { translateDomainError } from '@/lib/market/domain-errors';
import { classifyImportError } from '@/lib/market/import-monitor';
import { importMonitorLive, monitorImport } from '@/lib/market/import-monitor-server';
import { importTimingHeader } from '@/lib/importer/import-timing';
import { readUnverifiedStore, unverifiedStoreNotes } from '@/lib/importer/any-store-runtime';

const importRequestSchema = z.object({ url: z.string().max(3000), fresh: z.boolean().optional(), warm: z.boolean().optional(), cacheOnly: z.boolean().optional(), reuseRecent: z.boolean().optional() });
const recentOpenMs = 15_000;
const importCacheMs = 10 * 60_000;

// One isolate's in-flight imports and recent walls (lib/importer/import-flight.ts); D1 keeps the positive cache.
const flights = createImportFlights();
let nextCacheCleanupAt = 0;
// Rate-limit keys carry their minute, so expired rows never count: they are cleared on about one request in 50
// (by chance, not by a per-isolate counter: a short-lived isolate may never reach its 50th request).

export async function POST(request: Request) {
  const started = performance.now();
  const timings: { lookup?: number; merchant?: number; cacheWrite?: number; total: number } = { total: 0 };
  const timed = (response: Response) => {
    timings.total = performance.now() - started;
    response.headers.set('Server-Timing', importTimingHeader(timings));
    return response;
  };
  try {
    sameOrigin(request);
    // The session and the (small) body are read together.
    const [user, body] = await Promise.all([currentUser(), requestJson(request, 5000)]);
    const payload = importRequestSchema.safeParse(body);
    if (!payload.success || !payload.data.url) throw new HttpError(400, 'err_19');

    // One spelling per page (lib/importer/source-identity.ts): the cache key, the in-flight key and the URL fetched.
    let sourceUrl: string;
    try {
      // Pasted text around the link, click-tracking wrappers, eBay app/order links and phone pages read as the store page.
      sourceUrl = canonicalProductUrl(normalizeImportLink(payload.data.url).href);
    } catch (error) {
      // new URL() refuses text that is not a link with an English TypeError ("Invalid URL"): answer with the Atlas text,
      // which failure() also gives in Uzbek and English (lib/market/domain-errors.ts).
      throw new HttpError(400, error instanceof TypeError ? 'Введите полную ссылку, начиная с https://.' : (error as Error).message);
    }
    const now = Date.now();
    const db = database();
    const fresh = Boolean(payload.data.fresh);
    const locale = requestLocale(request);
    // The owner hears about every failed import at once (lib/market/import-monitor.ts); the form then says so.
    const monitored = importMonitorLive(request);
    const warm = Boolean(payload.data.warm);

    const failed = (error: unknown) => {
      if (error instanceof ProductPageRequiredError) {
        const page = new URL(sourceUrl);
        return json({
          sourceUrl: page.origin + page.pathname,
          error: importProductPageRequired(locale),
          errorKind: 'product-page-required',
          manualEntryAvailable: false,
        }, 422);
      }
      // Walmart through Bright Data: the collection is still running. The client asks again after retryAfterMs;
      // the same snapshot is polled, never collected (and paid for) twice.
      if (error instanceof ManualEntryFallbackError && error.reason === 'pending') {
        return json({ sourceUrl, pending: true, retryAfterMs: error.retryAfterMs ?? 4000, message: locale === 'ru' ? error.message : importPendingMessage(locale) }, 202);
      }
      const canManuallyEnter = error instanceof ManualEntryFallbackError || error instanceof Error && error.name === 'AbortError';
      // A store only the Tashkent gateway's Chrome reads, and the gateway did not answer (the computer is off, the page
      // timed out): the customer enters the details by hand, the same way as for a store Atlas never reads.
      const host = new URL(sourceUrl).hostname;
      if (canManuallyEnter && isBrowserStoreHost(host)) {
        const partial = error instanceof ManualEntryFallbackError ? error.partial : undefined;
        return json({ ...partial, sourceUrl, brand: partial?.brand ?? host.replace(/^(?:www2?|shop|api)\./, ''), warnings: partial?.warnings ?? [], error: importManualStoreMessage(locale), manualEntryAvailable: true, manualStore: true, monitored }, 422);
      }
      // A link outside the store list is answered in the customer's language, with the number of supported stores.
      const unsupported = error instanceof UnsupportedStoreError ? error : undefined;
      const message = canManuallyEnter
        ? importManualEntryMessage(locale)
        : unsupported ? serverError(locale, unsupported.code, { count: unsupported.supportedStoreCount })
        : locale === 'ru' ? (error as Error).message : translateDomainError((error as Error).message, locale) ?? apiErrorMessage(422, locale);
      const partial = error instanceof ManualEntryFallbackError ? error.partial : undefined;
      // When the store could not answer, the customer may fill it in and order by hand (orderByHand).
      // An errorKind of 'link' shows the store's message for a missing product.
      const kind = classifyImportError(error)?.kind;
      return json({ ...partial, sourceUrl, error: message, ...(unsupported ? { errorCode: unsupported.code } : {}), manualEntryAvailable: true, orderByHand: canManuallyEnter, monitored, ...(kind === 'link' ? { errorKind: 'link' } : {}) }, 422);
    };

    const reportFailure = (error: unknown, url: string, options: {replay?: boolean} = {}) => {
      const diagnostic = error instanceof ManualEntryFallbackError ? describeImportDiagnostic(error.diagnostic) : '';
      const event = classifyImportError(error, diagnostic);
      if (event) monitorImport(request, user, {host: new URL(url).hostname, url, ...event, quiet: warm, ...options});
    };

    // The import rate limit, charged at most once per request: before a store is asked, and before a recent wall is
    // answered again (each repeat tells the owner, so it must not be free: audit, 8 December 2026).
    let charged = false;
    const charge = async () => {
      if (charged) return;
      charged = true;
      for (const bucket of await importRateBuckets(user?.userId, request.headers.get('cf-connecting-ip'), now)) {
        const row = await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
          .bind(bucket.key, now + 120000).first<{ count: number }>();
        if (!row || row.count > bucket.limit) throw new HttpError(429, 'err_20');
      }
      if (Math.random() < 0.02) await db.prepare('DELETE FROM market_rate_limits WHERE expires_at < ?').bind(now).run();
    };

    // Answers that ask no store: a wall or an incomplete page from the last 90 s — with fresh (the link opened to
    // order, or "Retry automatic import") only from the last 15 s, so a one-off wall does not answer the customer's
    // retry, yet the store gets at most one live attempt per 15 s for the link — and the stored import. A stored
    // import is answered before the rate limit; a wall only after it is charged. Automatic opens can reuse a
    // just-completed warm check. An explicit retry needs a new answer. Amazon US prices depend on the delivery
    // location and are never cached.
    const known = async (cacheOnly = false) => {
      const page = new URL(sourceUrl);
      const host = page.hostname;
      if (!isSupportedStoreHost(host) || isManualEntryStoreHost(host) || isKnownNonProductImportUrl(page)) return undefined;
      const wall = cacheOnly ? undefined : flights.recentFailure(sourceUrl, fresh ? freshRetryGapMs : undefined);
      if (wall) {
        await charge();
        if (!warm) reportFailure(wall, sourceUrl, {replay: true});
        return failed(wall);
      }
      const recentOnly = !cacheOnly && fresh;
      if ((recentOnly && !payload.data.reuseRecent) || isAmazonUsUrl(new URL(sourceUrl))) return undefined;
      try {
        const lookupAt = Date.now();
        const cached = await db.prepare('SELECT payload,expires_at,updated_at FROM market_import_cache WHERE url=? AND expires_at>?')
          .bind(sourceUrl, lookupAt).first<{ payload: string; expires_at: number; updated_at: number }>();
        if (!cached || cached.updated_at > lookupAt || (recentOnly && cached.updated_at <= lookupAt - recentOpenMs)) return undefined;
        const data = parseImportSnapshot(cached.payload);
        if (!data) return undefined;
        if (cacheOnly) {
          const title = typeof data.title === 'string' ? data.title.slice(0, 500) : undefined;
          const brand = typeof data.brand === 'string' ? data.brand.slice(0, 200) : undefined;
          const images = dedupeSafeImages([data.image, ...(Array.isArray(data.images) ? data.images.slice(0, 12) : [])], sourceUrl);
          return title || images.length ? json({title, brand, images, cached: true}) : undefined;
        }
        return json({ ...data, fetchedAt: cached.updated_at, expiresAt: cached.expires_at, cached: true });
      } catch {
        // A cache fault is a miss. A live import still has to pass its rate limits before contacting the store.
      }
      return undefined;
    };
    // A short link is not a page yet: it is expanded (a request) only after the rate limit is charged.
    const short = isShortLink(new URL(sourceUrl));
    // A preview must never contact the merchant or expand a redirect on a cache miss.
    if (payload.data.cacheOnly) {
      // Preview requests have their own buckets so that polling cannot exhaust fresh imports.
      for (const bucket of await importRateBuckets(user?.userId, request.headers.get('cf-connecting-ip'), now)) {
        const key = bucket.key.replace(':import:', ':import-preview:');
        const row = await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
          .bind(key, now + 120000).first<{ count: number }>();
        if (!row || row.count > bucket.limit) throw new HttpError(429, 'err_20');
      }
      const cached = short ? undefined : await known(true);
      timings.lookup = performance.now() - started;
      return timed(cached ?? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }));
    }
    if (!short) {
      const answer = await known();
      if (answer) { timings.lookup = performance.now() - started; return timed(answer); }
    }

    await charge();

    if (short) {
      // a.co, amzn.to, amzn.eu, amzn.asia, ebay.us: at most 3 redirects in about 3 s, and the result must be a
      // supported store; otherwise the link stays as it was and is handled as before.
      sourceUrl = canonicalProductUrl((await expandShortLink(new URL(sourceUrl))).href);
      if (!isShortLink(new URL(sourceUrl))) {
        const answer = await known();
        if (answer) { timings.lookup = performance.now() - started; return timed(answer); }
      }
    }
    const page = new URL(sourceUrl);
    const host = page.hostname;
    if (isKnownNonProductImportUrl(page)) {
      const error = new ProductPageRequiredError();
      if (!warm) reportFailure(error, sourceUrl);
      timings.lookup = performance.now() - started;
      return timed(failed(error));
    }
    const liveLocationRequired = isAmazonUsUrl(page);

    // A site outside the store list, or a store Atlas cannot read, is not asked: the page opens the form for the
    // customer's own entry right away, with the confirmation checkbox, and the line can be ordered.
    if (!isSupportedStoreHost(host) || isManualEntryStoreHost(host)) {
      // Any other public store (8.12.2026, lib/importer/any-store.ts): its page is read once, straight from the VPS, and
      // only prefills the same hand-filled form, marked «магазин не проверен Atlas»; the price stays the customer's
      // confirmation that the operator checks before buying. Never cached; counted quietly for the 10:00 summary.
      const unverified = !isSupportedStoreHost(host) && !isShortLink(page) && !warm ? await readUnverifiedStore(sourceUrl) : undefined;
      if (unverified?.complete) {
        monitorImport(request, user, { host, url: sourceUrl, kind: 'unverified', quiet: true });
        return json({ ...unverified.partial, sourceUrl, error: unverifiedStoreNotes[locale === 'uz' || locale === 'oz' ? 'uz' : locale === 'en' ? 'en' : 'ru'], manualEntryAvailable: true, manualStore: true, unverifiedStore: true, monitored: false }, 422);
      }
      // A store Atlas does not read at all is demand the owner wants to see, with who asked (a known manual store,
      // such as Macy's, is the usual path and is not told).
      // The reason says which: a share link that did not open into a store page, or a store outside the list.
      if (!isSupportedStoreHost(host) && !warm) monitorImport(request, user, { host, url: sourceUrl, kind: 'unsupported', reason: isShortLink(page) ? 'share-link' : unverified?.reason ? 'not-supported:' + unverified.reason : 'not-supported' });
      return json({
        // What the page or the link itself showed (a name, a photo) when the page could not be read in full.
        ...(unverified ? { ...unverified.partial, unverifiedStore: true } : {}),
        sourceUrl,
        brand: unverified?.partial.brand ?? host.replace(/^(?:www2?|shop)\./, ''),
        warnings: unverified?.partial.warnings ?? [],
        error: importManualStoreMessage(locale),
        manualEntryAvailable: true,
        manualStore: true,
        monitored: monitored && !isSupportedStoreHost(host),
      }, 422);
    }

    // A warm request and an open for the same page share the store answer and its cache write.
    const url = sourceUrl;
    timings.lookup = performance.now() - started;
    const merchantStarted = performance.now();
    const { outcome, checkedAt: fetchedAt, leader } = await flights.run(url, async () => {
      try { return await fetchProduct(url, merchantRequest); }
      finally { timings.merchant = performance.now() - merchantStarted; }
    }, async ({outcome, checkedAt}) => {
      if (!outcome.ok) {
        reportFailure(outcome.error, url);
        if (isConfirmedEbaySoldOut(outcome.error)) {
          const error = outcome.error;
          deferBackground(import('@/lib/market/catalog-refresh').then(({ refreshCatalogFromLiveImport }) => refreshCatalogFromLiveImport(url, { error }, checkedAt)), 'Catalog live stock update failed');
        }
        return;
      }
      monitorImport(request, user, { host, url, kind: 'ok', quiet: warm });
      if (liveLocationRequired) return;
      const data = outcome.data;
      const cacheStarted = performance.now();
      try {
        // Save before replying so an immediate cart add can reuse the verified snapshot.
        await db.prepare('INSERT INTO market_import_cache (url,payload,expires_at,updated_at) VALUES (?,?,?,?) ON CONFLICT(url) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at,updated_at=excluded.updated_at WHERE excluded.updated_at>=market_import_cache.updated_at')
          .bind(url, JSON.stringify(data), checkedAt + importCacheMs, checkedAt).run();
        if (checkedAt >= nextCacheCleanupAt) {
          nextCacheCleanupAt = checkedAt + 60_000;
          // Cleanup is advisory: reads already exclude expired rows. Yield before running it on the VPS SQLite adapter.
          const cleanup = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() =>
            db.prepare('DELETE FROM market_import_cache WHERE url IN (SELECT url FROM market_import_cache WHERE expires_at < ? ORDER BY expires_at LIMIT 500)')
              .bind(checkedAt).run());
          deferBackground(cleanup, 'Import cache expiry cleanup failed');
        }
      } catch (error) {
        console.error('Import cache write failed', error instanceof Error ? error.name : 'unknown');
      }
      timings.cacheWrite = performance.now() - cacheStarted;
      // A catalog card of this page takes the fresh price too (at most every 30 minutes), after the answer is sent.
      deferBackground(import('@/lib/market/catalog-refresh').then(({ refreshCatalogFromLiveImport }) => refreshCatalogFromLiveImport(url, { data }, checkedAt)), 'Catalog live refresh failed');
    });
    timings.merchant ??= performance.now() - merchantStarted;
    if (!outcome.ok) {
      // The shared merchant attempt is counted once. A foreground follower still gets its own customer notice.
      if (!leader && !warm) reportFailure(outcome.error, url, {replay: true});
      return timed(failed(outcome.error));
    }
    return timed(json({ ...outcome.data, fetchedAt, expiresAt: fetchedAt + importCacheMs, cached: false }));
  } catch (error) {
    return timed(await failure(error, request));
  }
}
