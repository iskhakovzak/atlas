import { isPeriodLocked, lockedPeriodMessage } from "./finance";
import { accountingSettings, orderBooks } from "./finance-server";
import { database, HttpError, recordAudit } from "./server";
import {
  buildVatCalculation, vatCalculationSchema, vatQuoteFacts,
  type SavedVatScenario, type VatScenarioInput, type VatScenarioView,
} from "./vat-scenario";

type VatRow = { revision: number; created_at: number; calculation: string };
const columns = "SELECT revision,created_at,calculation FROM market_vat_scenarios WHERE month=?";
const decodeScenario = (row: VatRow): SavedVatScenario => ({
  revision: row.revision,
  createdAt: row.created_at,
  calculation: vatCalculationSchema.parse(JSON.parse(row.calculation)),
});

async function factsFor(month: string) {
  const orders = await orderBooks(month, month);
  return vatQuoteFacts(orders, month, orders.length >= 20_000);
}

export async function readVatScenario(month: string, revision?: number): Promise<VatScenarioView> {
  const db = database();
  const [latest, requested, quoteFacts, settings] = await Promise.all([
    db.prepare(columns + " ORDER BY revision DESC LIMIT 1").bind(month).first<VatRow>(),
    revision === undefined ? null : db.prepare(columns + " AND revision=?").bind(month, revision).first<VatRow>(),
    factsFor(month),
    accountingSettings(),
  ]);
  const selected = revision === undefined ? latest : requested;
  if (revision !== undefined && !selected) throw new HttpError(404, "Версия расчёта не найдена.");
  return {
    month,
    locked: isPeriodLocked(settings, month),
    quoteFacts,
    scenario: selected ? decodeScenario(selected) : null,
    latestRevision: latest?.revision ?? 0,
  };
}

/** Append a version while the period is open and the editor is looking at its latest revision. */
export async function saveVatScenario(
  month: string, expectedRevision: number, input: VatScenarioInput, user: { userId: string; email: string },
): Promise<VatScenarioView> {
  const quoteFacts = await factsFor(month);
  const revision = expectedRevision + 1;
  const createdAt = Date.now();
  const calculation = buildVatCalculation(input, quoteFacts);
  const saved = await database().prepare(`
    INSERT INTO market_vat_scenarios (month,revision,created_at,created_by,calculation)
    SELECT ?,?,?,?,?
    WHERE COALESCE((SELECT MAX(revision) FROM market_vat_scenarios WHERE month=?),0)=?
      AND NOT EXISTS (
        SELECT 1 FROM market_settings WHERE key='accounting' AND
        (CASE WHEN json_valid(value) THEN json_extract(value,'$.lockedThrough') END)>=?
      )
    ON CONFLICT(month,revision) DO NOTHING
  `).bind(month, revision, createdAt, user.userId, JSON.stringify(calculation), month, expectedRevision, month).run();
  if (!saved.meta.changes) {
    if (isPeriodLocked(await accountingSettings(), month)) throw new HttpError(409, lockedPeriodMessage(month));
    throw new HttpError(409, "Расчёт изменился. Откройте последнюю версию и повторите сохранение.");
  }
  // The scenario row carries its author and creation time even when the general audit log is unavailable.
  await recordAudit(user, "accounting.vat-scenario", "vat-scenario", month, { revision })
    .catch((error: unknown) => console.error("VAT scenario audit failed", error));
  return { month, locked: false, quoteFacts, scenario: { revision, createdAt, calculation }, latestRevision: revision };
}
