import { z } from 'zod';
import { database, sameOrigin, json, failure, HttpError, requestJson } from '@/lib/market/server';
import { currentUser } from '@/lib/auth/server';
import { quoteBuckets, quoteLink } from '@/lib/market/quote-request';

// "Count it with an operator" (owner, 11.12.2026): when the site cannot price a link, the page registers it here and
// shows a button to the Atlas bot with `?start=q_<id>`. Opening the bot hands the link to the operator as the
// customer's message (lib/market/telegram-menu-server.ts handleQuoteRequest), so nobody has to copy it by hand.
// The link is kept with the import outcomes (kind 'quote'): the same store, address and asker, and the same cleanup.
// Its reason is 'offered' until the bot hands it over ('sent'), so the daily summary tells offers from requests.
const quoteRequestSchema = z.object({ url: z.string().min(8).max(2000) });

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const [user, body] = await Promise.all([currentUser(), requestJson(request, 4000)]);
    const payload = quoteRequestSchema.safeParse(body);
    const url = payload.success ? quoteLink(payload.data.url) : null;
    if (!url) throw new HttpError(400, 'err_19');
    const db = database(), now = Date.now();
    for (const bucket of await quoteBuckets(user?.userId, request.headers.get('cf-connecting-ip'), now)) {
      const row = await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
        .bind(bucket.key, now + 1_200_000).first<{ count: number }>();
      if (!row || row.count > bucket.limit) throw new HttpError(429, 'err_20');
    }
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO market_import_outcomes (id,host,kind,reason,detail,url,user_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(id, url.hostname, 'quote', 'offered', null, url.href, user?.userId ?? null, now).run();
    return json({ id });
  } catch (error) {
    return failure(error, request);
  }
}
