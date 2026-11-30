import {isMerchantChallengePage} from './challenge.ts';
import type {EgressFetch} from './egress.ts';

export type MerchantRoute = {
  name: 'tashkent' | 'us-vps' | 'residential';
  fetch: EgressFetch;
  /** This route's turn for one request before the next route is asked; the default applies otherwise. */
  attemptMs?: (target: URL) => number | undefined;
};

/**
 * Per store host, the routes that just answered with a wall, a block redirect or an error. A remembered route is
 * skipped for a few minutes so the next product from the same store does not wait out the same refusal (3-9 s per
 * route); the last route is always asked. In memory only, per Worker isolate.
 */
export function createRouteMemory({ttlMs = 5 * 60_000, downMs = 30_000, now = Date.now}: {ttlMs?: number; downMs?: number; now?: () => number} = {}) {
  const failed = new Map<string, number>();
  const down = new Map<string, number>();
  const key = (route: string, host: string) => route + ' ' + host.toLowerCase();
  return {
    /**
     * The route itself did not answer (its proxy unreachable, a dead address, the gateway computer off behind its
     * tunnel): for `downMs` every store skips it while another route is left, instead of each import waiting on it.
     */
    isDown(route: string) {
      const until = down.get(route);
      if (until === undefined) return false;
      if (until > now()) return true;
      down.delete(route);
      return false;
    },
    transportFailed(route: string) { down.set(route, now() + downMs); },
    skip(route: string, host: string) {
      const until = failed.get(key(route, host));
      if (until === undefined) return false;
      if (until > now()) return true;
      failed.delete(key(route, host));
      return false;
    },
    failed(route: string, host: string) {
      if (failed.size > 2000) failed.clear();
      failed.set(key(route, host), now() + ttlMs);
    },
    answered(route: string, host: string) { failed.delete(key(route, host)); down.delete(route); },
  };
}
export type RouteMemory = ReturnType<typeof createRouteMemory>;

/**
 * A failure of the route itself rather than of the store: the proxy could not be reached (fetch threw a TypeError),
 * or its front answered 5xx (Cloudflare's 502/530 when the gateway computer behind the tunnel is off), or its answer
 * was not a proxy answer at all.
 */
export function isRouteTransportFailure(error: unknown) {
  if (!(error instanceof Error) || error.name === 'AbortError' || error.name === 'TimeoutError') return false;
  return error instanceof TypeError || /proxy rejected the request \(5\d\d\)|Malformed importer proxy response|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET/i.test(error.message);
}

/** Every route's outcome for one request, e.g. "tashkent:timeout us-vps:unreachable"; carried on the final error. */
export class MerchantRoutesError extends Error {
  readonly routes: string;
  /** Every route ran out of time (or was known to be down): the import reads as a timeout, not a store refusal. */
  readonly timedOut: boolean;
  constructor(routes: string[], cause: unknown) {
    super(`No merchant route answered (${routes.join(' ') || 'none'}).`, {cause});
    this.name = 'MerchantRoutesError';
    this.routes = routes.join(' ');
    this.timedOut = routes.length > 0 && routes.every(route => /:(?:timeout|down|skipped)$/.test(route));
  }
}

function outcomeOf(error: unknown) {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return 'timeout';
  const proxyStatus = error instanceof Error ? error.message.match(/proxy rejected the request \((\d{3})\)/i)?.[1] : undefined;
  if (proxyStatus) return 'proxy-' + proxyStatus;
  return isRouteTransportFailure(error) ? 'unreachable' : 'error';
}

/** Only configured server-owned routes; each attempt shares the caller's deadline. */
export function withMerchantRoutes(routes: MerchantRoute[], attemptMs = 3_000, memory?: RouteMemory): EgressFetch {
  return async (input, init) => {
    let failure: unknown;
    const host = new URL(String(input)).hostname;
    const outcomes: string[] = [];
    // A route whose transport just failed is left out while another one is available; if all are down, all are asked.
    const live = routes.filter(route => !memory?.isDown(route.name));
    const ladder = live.length ? live : routes;
    for (const route of routes) if (!ladder.includes(route)) outcomes.push(route.name + ':down');
    for (let i = 0; i < ladder.length; i++) {
      const route = ladder[i];
      if (init?.signal?.aborted) throw init.signal.reason;
      if (memory && i < ladder.length - 1 && memory.skip(route.name, host)) { outcomes.push(route.name + ':skipped'); continue; }
      try {
        const attemptLimit = i < ladder.length - 1 ? route.attemptMs?.(new URL(String(input))) ?? attemptMs : undefined;
        const attempt = attemptLimit !== undefined ? AbortSignal.timeout(attemptLimit) : undefined;
        const signal = attempt ? (init?.signal ? AbortSignal.any([init.signal, attempt]) : attempt) : init?.signal;
        // A proxy route learns the attempt's limit (a little less, for the way back), so its engines share that time
        // instead of the proxy's own 13 s that this attempt never waits for (proxy-client.mjs `deadlineMs`).
        const deadlineMs = attemptLimit !== undefined ? Math.max(1_000, attemptLimit - 300) : undefined;
        const response = await route.fetch(input, {...init, signal, ...(deadlineMs !== undefined ? {deadlineMs} : {})} as RequestInit);
        let retry = [403, 408, 429, 500, 502, 503, 504].includes(response.status);
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          try { retry = /^\/(?:blocked|captcha|challenge)\b/i.test(new URL(response.headers.get('location') ?? '', String(input)).pathname); } catch { /* Let the importer reject invalid redirects. */ }
        }
        if (response.ok && /text\/html/i.test(response.headers.get('content-type') ?? '')) {
          // Inspect a bounded prefix; never consume or copy the full merchant body.
          const clone = response.clone();
          const reader = clone.body?.getReader();
          if (reader) {
            const decoder = new TextDecoder();
            let head = '';
            try {
              while (head.length < 120_000) {
                const part = await reader.read();
                if (part.done) break;
                head += decoder.decode(part.value.subarray(0, 120_000 - head.length), {stream: true});
              }
              retry = isMerchantChallengePage(head);
            } finally { void reader.cancel().catch(() => {}); }
          }
        }
        if (retry && i < ladder.length - 1) {
          outcomes.push(`${route.name}:${response.status}${response.ok ? ':wall' : ''}`);
          memory?.failed(route.name, host);
          await response.body?.cancel();
          continue;
        }
        // The routes after this one are down, not asked: the refusal ends the ladder as their failure would have
        // (a transport failure), so the caller's direct retry still applies exactly as when the dead route was asked.
        if (retry && ladder.length < routes.length) {
          outcomes.push(`${route.name}:${response.status}${response.ok ? ':wall' : ''}`);
          memory?.failed(route.name, host);
          await response.body?.cancel();
          throw new MerchantRoutesError(outcomes, new TypeError('Merchant route is down.'));
        }
        if (!retry) memory?.answered(route.name, host);
        const headers = new Headers(response.headers);
        headers.set('x-atlas-route', route.name);
        if (outcomes.length) headers.set('x-atlas-routes', [...outcomes, `${route.name}:${response.status}`].join(' '));
        if (route.name === 'tashkent') headers.set('x-atlas-egress', 'direct');
        return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
      } catch (error) {
        if (error instanceof MerchantRoutesError || init?.signal?.aborted) throw error;
        // 401/403 from a proxy: its signature or configuration is wrong — never hidden behind another route.
        if (error instanceof Error && /proxy rejected the request \((?:401|403)\)/i.test(error.message)) throw error;
        // 400 means this proxy does not take the store (its host list predates it): the next route may.
        outcomes.push(route.name + ':' + outcomeOf(error));
        if (isRouteTransportFailure(error)) memory?.transportFailed(route.name);
        memory?.failed(route.name, host);
        failure = error;
      }
    }
    if (!failure) throw new Error('No merchant route is configured.');
    throw new MerchantRoutesError(outcomes, failure);
  };
}
