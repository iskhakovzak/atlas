import test from "node:test";
import assert from "node:assert/strict";
import { cartCustomsEstimate } from "../lib/market/allowance.ts";
import { buildCheckoutSnapshot, checkoutBreakdownTotals, checkoutSnapshotSchema, quoteFxGain } from "../lib/market/checkout-snapshot.ts";
import { addToCart, blank, cartSignature, checkoutCart, customsDutySoum, perKgSoumFor, products, quote, setCartCustoms, tariff } from "../lib/market/domain.ts";
import { promoDiscount } from "../lib/market/promo.ts";
import { customsVersion } from "../lib/market/world.ts";

test("checkout snapshot keeps the store and carrier amounts, Atlas fees and refundable advances distinct", () => {
  const config = {
    ...tariff, version: "snapshot-test", fx: 12_500, fxSource: "cbu", fxMarkup: 1.1,
    perKg: 100_000, margin: 0.09, reserve: 0.1, buyoutFee: 0.02, conversionFee: 0.01,
    deliveryMargin: 0.05, optionalServices: 1000,
  };
  const original = quote(80, 1.2, 1000, 1, 5, config, "express");
  const finalQuote = {
    ...original,
    serviceFees: [
      { id: "historical-service", rate: 0.01, amount: 5000 },
      { id: "shipping-insurance", rate: 0.039, amount: 25_000 },
    ],
    customsHelp: 50_000,
    customsDuty: 30_001,
    promoDiscount: 12_001,
    total: original.total + 30_000 + 50_000 + 30_001 - 12_001,
  };
  const snapshot = buildCheckoutSnapshot(finalQuote, 27_123);
  assert.deepEqual(checkoutSnapshotSchema.parse(JSON.parse(JSON.stringify(snapshot))), {
    version: 1, quoteId: original.id, tariffVersion: "snapshot-test", fx: 12_500,
    total: 1_419_500, balanceUsed: 27_123, payable: 1_392_377,
    goods: 909_091, merchantShipping: 62_500, carrierShipping: 120_000,
    shippingReserve: 12_000, customsAdvance: 30_001, storeShippingHold: 0,
    service: 90_000, buyout: 20_000, conversion: 10_000, fxGain: 90_909,
    deliveryMargin: 6000, additionalServices: 31_000, customsService: 50_000, promoDiscount: 12_001,
  });
  assert.equal(snapshot.goods + snapshot.fxGain, finalQuote.merchandise);
  assert.deepEqual(checkoutBreakdownTotals(snapshot), {
    external: 1_091_591, own: 285_908, advances: 42_001, discrepancy: 0, fundingDiscrepancy: 0,
  });
});

test("both order lines preserve one merchant charge, one carrier minimum and the final checkout allocation", () => {
  const now = Date.UTC(2026, 10, 21, 11);
  const item = (id, usd, boxedWeight) => ({
    ...products[0], id, name: id, usd, variants: ["One"], country: "США",
    sourceUrl: "https://www.amazon.com/dp/" + id, sourceShippingEstimated: true, sourceShippingUsd: 10,
    shippingKnown: true, weight: 1, boxedWeight,
  });
  const balance = 30_001;
  const funded = { ...blank(), entries: [
    { id: "seed", orderId: "seed", at: now - 1, amount: balance, debit: "adjustment", credit: "customer-credit", description: "Test balance" },
  ] };
  const one = addToCart(funded, item("cap", 17, 0.27), "One", now);
  const two = addToCart(one, item("belt", 23, 0.32), "One", now);
  const ready = setCartCustoms(two, { outsideUsed: true, help: true }, now, tariff);
  const customs = cartCustomsEstimate(ready, tariff, { name: "Zarina Karimova" }, ready.cartCustoms, now);
  const estimate = customsDutySoum(customs, tariff.fx);
  assert.ok(estimate > 0);
  const promoRule = { id: "test-promo", code: "TEST10", kind: "percent", value: 10 };
  const discount = promoDiscount(promoRule, ready.cart).total;
  const placed = checkoutCart(ready, "test-checkout", cartSignature(ready.cart), true, now, customsVersion,
    undefined, undefined, undefined, tariff, customs, estimate, { rule: promoRule, expected: discount });
  const snapshots = placed.orders.map((order) => buildCheckoutSnapshot(order.quote, order.balanceUsed));
  const sum = (key) => snapshots.reduce((total, snapshot) => total + snapshot[key], 0);

  assert.equal(snapshots.length, 2);
  assert.equal(new Set(placed.orders.map((order) => order.payment.id)).size, 1);
  assert.equal(sum("storeShippingHold"), 0);
  assert.equal(sum("merchantShipping"), Math.ceil(7.99 * tariff.fx));
  assert.equal(sum("vat"), Math.round((ready.cart.reduce((sum, line) => sum + line.quote.total, 0) - discount) * 0.12));
  // A new cart travels express (owner, 29.11.2026).
  assert.equal(sum("carrierShipping"), perKgSoumFor(tariff, "express"));
  assert.equal(sum("customsAdvance"), estimate);
  assert.equal(sum("promoDiscount"), discount);
  assert.equal(sum("balanceUsed"), balance);
  assert.equal(sum("payable"), placed.orders.reduce((total, order) => total + order.payment.amount, 0));
  assert.equal(sum("total"), sum("payable") + balance);
  for (const snapshot of snapshots) {
    assert.equal(checkoutSnapshotSchema.safeParse(snapshot).success, true);
    assert.equal(checkoutBreakdownTotals(snapshot).discrepancy, 0);
    assert.equal(checkoutBreakdownTotals(snapshot).fundingDiscrepancy, 0);
  }
});

const olderQuote = {
  id: "older-quote", createdAt: 1000, expiresAt: 2000, tariffVersion: "older-tariff", weight: 1,
  merchandise: 1_000_000, service: 70_000, shipping: 150_000, reserve: 10_000, total: 1_230_000,
};

test("optional old quote fields become zero allocations without manufacturing an exchange rate or a payment", () => {
  assert.equal(quoteFxGain(olderQuote), 0);
  assert.equal(quoteFxGain({ ...olderQuote, fxMarkup: 1 }), 0);
  const snapshot = buildCheckoutSnapshot(olderQuote, olderQuote.total);
  assert.equal(snapshot.payable, 0);
  assert.equal(snapshot.goods, olderQuote.merchandise);
  assert.equal(snapshot.fx, undefined);
  for (const kind of ["merchantShipping", "storeShippingHold", "buyout", "conversion", "fxGain", "deliveryMargin", "customsAdvance", "customsService", "additionalServices", "promoDiscount"]) {
    assert.equal(snapshot[kind], 0, kind);
  }
  assert.deepEqual(checkoutBreakdownTotals(snapshot), {
    external: 1_150_000, own: 70_000, advances: 10_000, discrepancy: 0, fundingDiscrepancy: 0,
  });
});

test("snapshot structure rejects invalid money while reconciliation exposes differences without changing the original total", () => {
  const snapshot = buildCheckoutSnapshot({ ...olderQuote, total: olderQuote.total + 1 }, 0);
  assert.equal(checkoutSnapshotSchema.safeParse(snapshot).success, true);
  assert.equal(snapshot.total, olderQuote.total + 1);
  assert.equal(checkoutBreakdownTotals(snapshot).discrepancy, 1);
  assert.equal(checkoutBreakdownTotals({ ...snapshot, payable: snapshot.payable + 2 }).fundingDiscrepancy, -2);
  for (const value of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(checkoutSnapshotSchema.safeParse({ ...snapshot, goods: value }).success, false, String(value));
  }
  assert.equal(checkoutSnapshotSchema.safeParse({ ...snapshot, version: 2 }).success, false);
});
