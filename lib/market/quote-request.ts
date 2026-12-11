// "Count it with an operator" (owner, 11.12.2026): a link the site could not price, registered by the link-order page
// (app/api/import/quote/route.ts) and handed to the operator when the customer opens the bot with `?start=q_<id>`
// (lib/market/telegram-menu-server.ts handleQuoteRequest). No Cloudflare imports: tests load it directly.
import { normalizeImportLink } from '../importer/short-links.ts';

/** A store page address worth a human look: http(s), a real host, no credentials, not Atlas itself. */
export function quoteLink(value: string): URL | null {
  try {
    const url = new URL(normalizeImportLink(value).href);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /(^|\.)atlasmarket\.uz$/i.test(url.hostname)) return null;
    return url.href.length <= 2000 ? url : null;
  } catch {
    return null;
  }
}

/** Ten-minute buckets: a person asks a few times, the guests together a few dozen times. */
export async function quoteBuckets(userId: string | undefined, edgeIp: string | null, now: number) {
  const slot = Math.floor(now / 600_000);
  if (userId) return [{ key: `${userId}:quote:${slot}`, limit: 6 }];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(edgeIp?.trim().slice(0, 80) || 'unknown'));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [{ key: `guest:quote:${hash}:${slot}`, limit: 6 }, { key: `guest:quote:global:${slot}`, limit: 60 }];
}
