import { z } from "zod";
import { checkoutBreakdownTotals } from "./checkout-snapshot.ts";
import type { OrderFinance } from "./finance.ts";

export const maxVatEstimateAmount = 1_000_000_000_000_000;
const wholeUzs = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const vatComponentSchema = z.object({
  amountUzs: wholeUzs.max(maxVatEstimateAmount),
  rateBps: z.number().int().min(0).max(10_000),
  amountIncludesVat: z.boolean(),
}).strict();
export type VatComponent = z.infer<typeof vatComponentSchema>;

export const vatScenarioInputSchema = z.object({
  own: vatComponentSchema.nullable(),
  taxAgent: vatComponentSchema.nullable(),
  rationale: z.string().trim().min(8).max(500),
}).strict();
export type VatScenarioInput = z.infer<typeof vatScenarioInputSchema>;

const vatSplitSchema = z.object({ net: wholeUzs, vat: wholeUzs, gross: wholeUzs });
const periodFactsSchema = z.object({
  paidMarks: z.number().int().nonnegative(),
  matchedQuotes: z.number().int().nonnegative(),
  quotedOwnFees: wholeUzs,
  customsAdvances: wholeUzs,
  possiblyIncomplete: z.boolean(),
});
export type VatPeriodFacts = z.infer<typeof periodFactsSchema>;

/** VAT on an order: 12 % of the sales total after discounts (domain.ts orderBill; promo.ts compares a minimum with it). */
export const orderVatRateBps = 1200;

/** Amounts explain the scenario. No tax is assessed or charged here. */
export function splitVat({ amountUzs, rateBps, amountIncludesVat }: VatComponent): z.infer<typeof vatSplitSchema> {
  const rate = BigInt(rateBps);
  const scale = BigInt(10_000);
  const denominator = amountIncludesVat ? scale + rate : scale;
  const vat = Number((BigInt(amountUzs) * rate + denominator / BigInt(2)) / denominator);
  return {
    net: amountIncludesVat ? amountUzs - vat : amountUzs,
    vat,
    gross: amountIncludesVat ? amountUzs : amountUzs + vat,
  };
}

export const vatCalculationSchema = z.object({
  version: z.literal(1),
  input: vatScenarioInputSchema,
  own: vatSplitSchema.nullable(),
  taxAgent: vatSplitSchema.nullable(),
  quoteFacts: periodFactsSchema,
});
export type VatCalculation = z.infer<typeof vatCalculationSchema>;
export type SavedVatScenario = { revision: number; createdAt: number; calculation: VatCalculation };
export type VatScenarioView = {
  month: string;
  locked: boolean;
  quoteFacts: VatPeriodFacts;
  scenario: SavedVatScenario | null;
  latestRevision: number;
};

export function buildVatCalculation(input: VatScenarioInput, quoteFacts: VatPeriodFacts): VatCalculation {
  return {
    version: 1,
    input,
    own: input.own ? splitVat(input.own) : null,
    taxAgent: input.taxAgent ? splitVat(input.taxAgent) : null,
    quoteFacts,
  };
}

/** Original quotes of orders marked paid. Later adjustments and undocumented rows require reconciliation. */
export function vatQuoteFacts(
  orders: readonly Pick<OrderFinance, "status" | "month" | "checkoutSnapshot">[],
  month: string,
  possiblyIncomplete = false,
): VatPeriodFacts {
  let paidMarks = 0, matchedQuotes = 0, quotedOwnFees = 0, customsAdvances = 0;
  for (const order of orders) {
    if (order.status !== "paid" || order.month !== month) continue;
    paidMarks++;
    const snapshot = order.checkoutSnapshot;
    if (!snapshot) continue;
    const totals = checkoutBreakdownTotals(snapshot);
    if (totals.discrepancy || totals.fundingDiscrepancy || totals.own < 0) continue;
    if (!Number.isSafeInteger(quotedOwnFees + totals.own) || !Number.isSafeInteger(customsAdvances + snapshot.customsAdvance)) {
      possiblyIncomplete = true;
      continue;
    }
    matchedQuotes++;
    quotedOwnFees += totals.own;
    customsAdvances += snapshot.customsAdvance;
  }
  return { paidMarks, matchedQuotes, quotedOwnFees, customsAdvances, possiblyIncomplete };
}
