import {readFileSync} from 'node:fs';
import {signCatalogRefreshRequest} from '../lib/market/catalog-refresh-auth.ts';

// Shared by the VPS timer scripts that run inside atlas-web (`docker exec atlas-web node … scripts/vps-*.mjs`).
// Secrets come from the mounted runtime configuration and never reach the log.

/** The production server inside the container. */
export const loopbackOrigin = 'http://127.0.0.1:3000';
/** The public site the routes see when a job asks as it (live-only work such as Telegram messages). */
export const publicHost = 'atlasmarket.uz';

/** A runtime secret: the process environment first, then ATLAS_ENV_FILE. Throws `missing_secret` without one. */
export function runtimeSecret(name, environment = process.env) {
  const direct = environment[name];
  if (typeof direct === 'string' && direct.trim()) return direct;
  const configuration = environment.ATLAS_ENV_FILE ? JSON.parse(readFileSync(environment.ATLAS_ENV_FILE, 'utf8')) : {};
  const value = configuration[name];
  if (typeof value !== 'string' || !value.trim()) throw new Error('missing_secret');
  return value;
}

/**
 * One signed POST to an internal route (lib/market/catalog-refresh-auth.ts: the time, method and path are signed).
 * `publicSite` forwards the public host and HTTPS, which the server trusts for its own names (VINEXT_TRUSTED_HOSTS),
 * so the route treats the call like one through the public edge.
 */
export async function signedInternalRequest(path, secret, {fetcher = fetch, timeoutMs = 100_000, now = Date.now(), publicSite = false} = {}) {
  const timestamp = String(now);
  return fetcher(loopbackOrigin + path, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'x-atlas-refresh-timestamp': timestamp,
      'x-atlas-refresh-signature': await signCatalogRefreshRequest(secret, timestamp, path),
      ...(publicSite ? {'x-forwarded-host': publicHost, 'x-forwarded-proto': 'https'} : {}),
    },
  });
}

/** A non-negative whole number from a response, else 0: only counts reach the journal. */
export const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
