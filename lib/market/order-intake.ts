export type OrderIntake = { paused: boolean; updatedAt: number };

const settingKey = 'checkout-paused';
export const orderIntakePausedCode = 'err_104';

// Checkout reads this predicate in the same write that saves the new orders. The absent setting is open.
export const orderIntakeOpen = `NOT EXISTS (SELECT 1 FROM market_settings WHERE key='${settingKey}' AND value='true')`;
export const orderIntakeOpenQuery = `SELECT ${orderIntakeOpen} AS accepting`;
export function checkoutCommitWasPaused(result: { results: unknown[] }) {
  return (result.results[0] as { accepting: 0 | 1 } | undefined)?.accepting === 0;
}

type WriteResult = { meta: { changes: number } };
type Bound = { first<T>(): Promise<T | null>; run(): Promise<WriteResult> };
type ReadDb = { prepare(sql: string): { bind(...values: unknown[]): Bound } };
type WriteDb = ReadDb & { batch(statements: Bound[]): Promise<Array<WriteResult & { results: unknown[] }>> };

export async function readOrderIntake(db: ReadDb): Promise<OrderIntake> {
  const row = await db.prepare('SELECT value,updated_at FROM market_settings WHERE key=?')
    .bind(settingKey).first<{ value: string; updated_at: number }>();
  return { paused: row?.value === 'true', updatedAt: row?.updated_at ?? 0 };
}

/** Only the version seen by the operator can change. The setting and its audit event commit together. */
export async function saveOrderIntake(
  db: WriteDb,
  paused: boolean,
  expectedUpdatedAt: number,
  actor: { userId: string; email: string },
  now = Date.now(),
): Promise<OrderIntake | null> {
  const value = String(paused), updatedAt = Math.max(now, expectedUpdatedAt + 1);
  const [write] = await db.batch([
    db.prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by)
      SELECT ?,?,?,?
      WHERE COALESCE((SELECT updated_at FROM market_settings WHERE key=?),0)=?
        AND COALESCE((SELECT value FROM market_settings WHERE key=?),'false')<>?
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
      .bind(settingKey,value,updatedAt,actor.userId,settingKey,expectedUpdatedAt,settingKey,value),
    db.prepare(`INSERT INTO market_audit_events (id,actor_id,actor_email,action,entity_type,entity_id,details,created_at)
      SELECT ?,?,?,'checkout.intake','settings',?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(),actor.userId,actor.email.toLowerCase(),settingKey,JSON.stringify({paused}),updatedAt),
  ]);
  if (write.meta.changes === 1) return { paused, updatedAt };
  const current = await readOrderIntake(db);
  return current.paused === paused ? current : null;
}

export async function commitCheckoutAccount(
  db: WriteDb, account: { userId: string; revision: number; serialized: string }, now: number,
): Promise<{ saved: true } | { saved: false; code: string }> {
  const [write,intake] = await db.batch([
    db.prepare(`UPDATE market_accounts SET state=?,revision=revision+1,updated_at=?
      WHERE user_id=? AND revision=? AND ${orderIntakeOpen}`)
      .bind(account.serialized,now,account.userId,account.revision),
    db.prepare(orderIntakeOpenQuery).bind(),
  ]);
  if (write.meta.changes === 1) return { saved: true };
  return { saved: false, code: checkoutCommitWasPaused(intake) ? orderIntakePausedCode : 'err_4' };
}
