import type { Notification, State } from './domain.ts';
import type { NoticeOrder } from './telegram-notices.ts';
import { newNotices, type TelegramLanguage } from './telegram-state.ts';

type NoticeBatch = {
  since: number;
  language: TelegramLanguage;
  notices: Notification[];
  orders: NoticeOrder[];
};

export type QueuedOrderNotices = {
  account_id: string;
  revision: number;
  payload: string;
  queued_at: number;
  message_index: number;
  attempts: number;
  lease: string | null;
};

/** Insert before the account update, in the same transaction and guarded by the same revision. */
export function queueOrderNotices(db: D1Database, id: string, revision: number, previous: State, next: State, now: number) {
  const since = next.communication.telegramSince;
  if (since === undefined) return null;
  const notices = newNotices(previous, next, now);
  const ids = new Set(notices.map(notice => notice.orderId));
  const orders = next.orders.filter(order => ids.has(order.id)).map(({ id, product, status, transitStage, cancelled }) =>
    ({ id, product: { name: product.name, brand: product.brand }, status, transitStage, cancelled }));
  const payload: NoticeBatch = { since, language: next.communication.language, notices, orders };
  return db.prepare(`INSERT INTO market_telegram_order_notice_queue (account_id,revision,payload,queued_at,due_at)
    SELECT user_id,revision+1,?,?,? FROM market_accounts WHERE user_id=? AND revision=?`)
    .bind(JSON.stringify(payload), now, now, id, revision);
}

export function queuedNoticeBatch(job: QueuedOrderNotices): NoticeBatch {
  return JSON.parse(job.payload) as NoticeBatch;
}

/** Only a customer's oldest pending revision may be claimed, even while it is waiting to retry. */
export async function claimOrderNotices(db: D1Database, now: number, accountId?: string) {
  const job = await db.prepare(`SELECT job.account_id,job.revision,job.payload,job.queued_at,job.message_index,job.attempts,job.lease
    FROM market_telegram_order_notice_queue job
    WHERE job.due_at<=? AND (? IS NULL OR job.account_id=?)
    AND NOT EXISTS (SELECT 1 FROM market_telegram_order_notice_queue older
      WHERE older.account_id=job.account_id AND older.revision<job.revision)
    ORDER BY job.due_at,job.queued_at,job.account_id LIMIT 1`)
    .bind(now, accountId ?? null, accountId ?? null).first<QueuedOrderNotices>();
  if (!job) return null;
  const lease = crypto.randomUUID();
  const claimed = await db.prepare(`UPDATE market_telegram_order_notice_queue SET lease=?,due_at=?,attempts=attempts+1
    WHERE account_id=? AND revision=? AND due_at<=? AND message_index=? AND lease IS ? AND attempts=?`)
    .bind(lease, now + 45_000, job.account_id, job.revision, now, job.message_index, job.lease, job.attempts).run();
  return claimed.meta.changes === 1 ? { job, lease } : null;
}

export async function settleOrderNotices(
  db: D1Database,
  job: QueuedOrderNotices,
  lease: string,
  result: 'done' | { nextMessage: number; due: number } | { retryAt: number },
) {
  const active = 'WHERE account_id=? AND revision=? AND lease=?';
  if (result === 'done') {
    await db.prepare('DELETE FROM market_telegram_order_notice_queue '+active).bind(job.account_id, job.revision, lease).run();
  } else if ('nextMessage' in result) {
    await db.prepare('UPDATE market_telegram_order_notice_queue SET message_index=?,due_at=?,attempts=0,lease=NULL '+active)
      .bind(result.nextMessage, result.due, job.account_id, job.revision, lease).run();
  } else {
    await db.prepare('UPDATE market_telegram_order_notice_queue SET due_at=?,lease=NULL '+active)
      .bind(result.retryAt, job.account_id, job.revision, lease).run();
  }
}
