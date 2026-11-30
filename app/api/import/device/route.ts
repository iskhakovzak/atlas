import { z } from 'zod';
import { extractDevicePage, maxDevicePageChars, validateManualSourceUrl } from '@/lib/importer/fetch';
import { canonicalProductUrl, ProductPageRequiredError } from '@/lib/importer/source-identity';
import { desktopStoreUrl } from '@/lib/importer/short-links';
import { database, sameOrigin, json, failure, HttpError, requestJson } from '@/lib/market/server';
import { currentUser } from '@/lib/auth/server';
import { importRateBuckets } from '@/lib/market/import-preview';
import { importProductPageRequired, requestLocale } from '@/lib/market/i18n';

// POST /api/import/device — a product page the customer's own device loaded (the app's native HTTP on the phone, or
// the desktop bookmarklet on the store page), for stores whose bot walls refuse every server address (30.11.2026).
// The page is untrusted input: same-origin only, its own rate limit, a size cap, the store allowlist, server-side
// extraction only. The answer is always the manual-entry form, prefilled, for the customer to confirm; it is never
// cached, never a verified quote and never updates the catalog (lib/importer/fetch.ts extractDevicePage).
const schema = z.object({ url: z.string().max(3000), html: z.string().max(maxDevicePageChars) });

const notes = {
  ru: 'Страница прочитана на вашем устройстве. Сверьте цену и вариант со страницей магазина и подтвердите — оператор Atlas сверит их перед выкупом.',
  uz: 'Sahifa qurilmangizda o‘qildi. Narx va variantni do‘kon sahifasi bilan solishtirib tasdiqlang — Atlas operatori xariddan oldin ularni tekshiradi.',
  en: 'The page was read on your device. Check the price and option against the store page and confirm — an Atlas operator checks them before buying.',
};

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const [user, body] = await Promise.all([currentUser(), requestJson(request, 4_000_000)]);
    const payload = schema.safeParse(body);
    if (!payload.success) throw new HttpError(400, 'err_19');
    const locale = requestLocale(request);
    let sourceUrl: string;
    try { sourceUrl = canonicalProductUrl(desktopStoreUrl(validateManualSourceUrl(payload.data.url)).href); }
    catch { throw new HttpError(400, 'Введите полную ссылку, начиная с https://.'); }
    const now = Date.now(), db = database();
    for (const bucket of await importRateBuckets(user?.userId, request.headers.get('cf-connecting-ip'), now)) {
      const row = await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
        .bind(bucket.key.replace(':import:', ':import-device:'), now + 120000).first<{ count: number }>();
      if (!row || row.count > bucket.limit) throw new HttpError(429, 'err_20');
    }
    let answer;
    try { answer = extractDevicePage(sourceUrl, payload.data.html); }
    catch (error) {
      if (!(error instanceof ProductPageRequiredError)) throw error;
      const page = new URL(sourceUrl);
      return json({ sourceUrl: page.origin + page.pathname, error: importProductPageRequired(locale), errorKind: 'product-page-required', manualEntryAvailable: false }, 422);
    }
    const note = locale === 'uz' || locale === 'oz' ? notes.uz : locale === 'en' ? notes.en : notes.ru;
    return json({
      ...answer.partial,
      sourceUrl,
      warnings: answer.partial.warnings ?? [],
      error: answer.kind === 'device' ? note : answer.message,
      manualEntryAvailable: true,
      orderByHand: true,
      ...(answer.kind === 'manual' ? { manualStore: true } : {}),
      fromDevice: answer.kind === 'device',
    }, 422);
  } catch (error) {
    return failure(error, request);
  }
}
