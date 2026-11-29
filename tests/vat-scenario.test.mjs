import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCheckoutSnapshot } from '../lib/market/checkout-snapshot.ts';
import { quote } from '../lib/market/domain.ts';
import { buildVatCalculation, maxVatEstimateAmount, splitVat, vatCalculationSchema, vatQuoteFacts, vatScenarioInputSchema } from '../lib/market/vat-scenario.ts';

test('extracts inclusive VAT and adds exclusive VAT, rounding to a whole sum without overflow', () => {
  assert.deepEqual(splitVat({ amountUzs: 112_000, rateBps: 1_200, amountIncludesVat: true }), { net: 100_000, vat: 12_000, gross: 112_000 });
  assert.deepEqual(splitVat({ amountUzs: 100_000, rateBps: 1_200, amountIncludesVat: false }), { net: 100_000, vat: 12_000, gross: 112_000 });
  assert.equal(splitVat({ amountUzs: 5, rateBps: 1_000, amountIncludesVat: false }).vat, 1);
  assert.equal(splitVat({ amountUzs: maxVatEstimateAmount, rateBps: 10_000, amountIncludesVat: false }).gross, 2 * maxVatEstimateAmount);
});

test('a saved scenario carries independent inputs, explicit unknowns and the source quote facts', () => {
  const input = vatScenarioInputSchema.parse({
    own: { amountUzs: 112_000, rateBps: 1_200, amountIncludesVat: true },
    taxAgent: null,
    rationale: 'Сценарий для сверки договора',
  });
  const facts = { paidMarks: 3, matchedQuotes: 2, quotedOwnFees: 112_000, customsAdvances: 18_000, possiblyIncomplete: false };
  const saved = vatCalculationSchema.parse(JSON.parse(JSON.stringify(buildVatCalculation(input, facts))));
  assert.equal(saved.own.vat, 12_000);
  assert.equal(saved.taxAgent, null);
  assert.equal(saved.quoteFacts.customsAdvances, 18_000);
  for (const own of [{ ...input.own, rateBps: 12.5 }, { ...input.own, amountUzs: -1 }, { ...input.own, amountUzs: maxVatEstimateAmount + 1 }]) {
    assert.equal(vatScenarioInputSchema.safeParse({ ...input, own }).success, false);
  }
  assert.equal(vatScenarioInputSchema.safeParse({ ...input, clientComputedVat: 1 }).success, false);
});

test('period facts omit cancelled, pending, foreign-month, legacy and inconsistent snapshots', () => {
  const month = '2026-11';
  const q = quote(100, 1, 100);
  const valid = buildCheckoutSnapshot({ ...q, total: q.total + 50_000, customsDuty: 50_000 }, 0);
  const paid = { month, status: 'paid', checkoutSnapshot: valid };
  const facts = vatQuoteFacts([
    paid, { ...paid, checkoutSnapshot: undefined }, { ...paid, checkoutSnapshot: { ...valid, total: valid.total + 1 } },
    { ...paid, status: 'cancelled' }, { ...paid, status: 'refunded' }, { ...paid, status: 'pending' }, { ...paid, month: '2026-10' },
  ], month);
  assert.deepEqual(facts, {
    paidMarks: 3,
    matchedQuotes: 1,
    quotedOwnFees: q.service + q.buyout + q.conversion + q.deliveryMargin + valid.fxGain,
    customsAdvances: 50_000,
    possiblyIncomplete: false,
  });
  assert.equal(vatQuoteFacts([paid], month, true).possiblyIncomplete, true);
});
