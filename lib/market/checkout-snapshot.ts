import { z } from "zod";
import type { Quote } from "./domain.ts";

const wholeUzs = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

/** The original server-approved amounts. Later changes and settlements belong to the order, outside this snapshot. */
export const checkoutSnapshotSchema = z.object({
  version: z.literal(1),
  quoteId: z.string(),
  tariffVersion: z.string(),
  fx: z.number().finite().positive().optional(),
  total: wholeUzs,
  balanceUsed: wholeUzs,
  payable: wholeUzs,
  goods: wholeUzs,
  merchantShipping: wholeUzs,
  carrierShipping: wholeUzs,
  shippingReserve: wholeUzs,
  customsAdvance: wholeUzs,
  vat: wholeUzs.optional(),
  storeShippingHold: wholeUzs,
  service: wholeUzs,
  buyout: wholeUzs,
  conversion: wholeUzs,
  fxGain: wholeUzs,
  deliveryMargin: wholeUzs,
  additionalServices: wholeUzs,
  customsService: wholeUzs,
  promoDiscount: wholeUzs,
});
export type CheckoutSnapshot = z.infer<typeof checkoutSnapshotSchema>;

/** The exchange markup already included in the quoted merchandise. A manual rate carries no separate markup. */
export function quoteFxGain(quote: Pick<Quote, "fxMarkup" | "merchandise">): number {
  return quote.fxMarkup ? Math.round(quote.merchandise * (1 - 1 / quote.fxMarkup)) : 0;
}

export function buildCheckoutSnapshot(quote: Quote, balanceUsed: number): CheckoutSnapshot {
  const fxGain = quoteFxGain(quote);
  const includedServiceFees = (quote.serviceFees ?? []).reduce((sum, fee) => sum + fee.amount, 0)
    + (quote.parcelServiceFees ?? []).reduce((sum, fee) => sum + fee.amount, 0);
  return {
    version: 1,
    quoteId: quote.id,
    tariffVersion: quote.tariffVersion,
    ...(quote.fx === undefined ? {} : { fx: quote.fx }),
    total: quote.total,
    balanceUsed,
    payable: quote.total - balanceUsed,
    goods: quote.merchandise - fxGain,
    merchantShipping: quote.sourceShipping ?? 0,
    carrierShipping: quote.shipping,
    shippingReserve: quote.reserve,
    customsAdvance: quote.customsDuty ?? 0,
    ...(quote.vat === undefined ? {} : { vat: quote.vat }),
    storeShippingHold: quote.storeShippingHold ?? 0,
    service: quote.service,
    buyout: quote.buyout ?? 0,
    conversion: quote.conversion ?? 0,
    fxGain,
    deliveryMargin: quote.deliveryMargin ?? 0,
    additionalServices: (quote.optionalServices ?? 0) + includedServiceFees,
    customsService: quote.customsHelp ?? 0,
    promoDiscount: quote.promoDiscount ?? 0,
  };
}

/** Operational groupings used to check the quote. The store delivery hold sits outside the bill. */
export function checkoutBreakdownTotals(snapshot: CheckoutSnapshot) {
  const external = snapshot.goods + snapshot.merchantShipping + snapshot.carrierShipping;
  const own = snapshot.service + snapshot.buyout + snapshot.conversion + snapshot.fxGain +
    snapshot.deliveryMargin + snapshot.additionalServices + snapshot.customsService - snapshot.promoDiscount;
  const advances = snapshot.shippingReserve + snapshot.customsAdvance;
  return {
    external,
    own,
    advances,
    discrepancy: snapshot.total - external - own - advances - (snapshot.vat ?? 0),
    fundingDiscrepancy: snapshot.total - snapshot.balanceUsed - snapshot.payable,
  };
}
