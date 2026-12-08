import type {State} from './domain.ts';

// The full passport series, number and PINFL are kept as text in market_identity_documents.confirmed_data (the
// account JSON keeps only the last digits). When a recipient or a passport is removed from the account, those
// rows go too (audit, 8 December 2026): before, they stayed until the whole account was deleted.

type DocumentsDb = {prepare(sql: string): {bind(...values: unknown[]): {run(): Promise<unknown>}}};

const documentIds = (state: State) =>
  new Set([...(state.identityProfiles ?? []), ...(state.identityProfile ? [state.identityProfile] : [])].map(profile => profile.documentId).filter(Boolean));

/** Passport documents the account had before an action and no longer has after it. */
export function droppedIdentityDocuments(before: State, after: State): string[] {
  const kept = documentIds(after);
  return [...documentIds(before)].filter(id => !kept.has(id));
}

/**
 * Removes the typed passport details of these documents, only among the user's own rows. A typed entry ("ID-…")
 * is deleted; an older scan keeps its row and file for the customer to delete under "Документы" (its R2 object is
 * removed there, or with the account), but its typed details are cleared.
 */
export async function forgetIdentityDocuments(db: DocumentsDb, userId: string, ids: string[], now = Date.now()) {
  const list = [...new Set(ids)].filter(id => id && id.length <= 100).slice(0, 50);
  if (!list.length) return;
  const marks = list.map(() => '?').join(',');
  await db.prepare(`DELETE FROM market_identity_documents WHERE user_id=? AND object_key='' AND id IN (${marks})`).bind(userId, ...list).run();
  await db.prepare(`UPDATE market_identity_documents SET confirmed_data=NULL,status='uploaded',updated_at=? WHERE user_id=? AND object_key<>'' AND id IN (${marks})`).bind(now, userId, ...list).run();
}
