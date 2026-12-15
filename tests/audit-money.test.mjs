import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addToCart, advanceOrder, approveCustomsExtra, approveExtra, blank, orderChargeableWeight, reportParcelClaim, cancelExtraCharge, cancelRefundAmount, cartSignature, checkoutCart,
  confirmCustomsDuty, confirmDemoBatchPayment, confirmDemoPayment, inspectWarehouseOrder, orderPayable, payExtraCharge,
  pendingBatchPaymentAmount, receiveOrder, renewCart, pricingSchema, upgradePricing, normalizePricing, orderBill, setCartDeliverySpeed, serviceFeesOf, storeOrderKey, storeParcelKey, balanceOf, cancelOrder, declineWarehouseService, parcelServiceFeesOf, readyToWeigh, saveDeliveryProfile, customsDutySoum, setBatchPaymentOnReceipt, setCartCustoms, setCartServices, setParcel, tariff,
} from '../lib/market/domain.ts';
import { cartCustomsEstimate, countsTowardAllowance } from '../lib/market/allowance.ts';
import { paddedWeight } from "../lib/market/world.ts";
import { ledgerCsv, monthSummary, obligations, orderFinance, ordersCsv } from "../lib/market/finance.ts";
import { actionSchema, applyAction } from "../lib/market/actions.ts";
import { invoiceData, syncOrderLedger } from "../lib/market/finance-auto.ts";
import { feeLines, writeProjection } from "../lib/market/projection.ts";
import { summarizeSavedQuotes } from "../lib/market/admin-finance.ts";
import { routeHarness } from "./support/route-harness.mjs";
import { catalogCosts, dealQuote } from "../lib/market/deals.ts";
import { promoOrderSum, promoProblem } from "../lib/market/promo.ts";
import { orderCustomerTotal } from '../lib/market/order-groups.ts';
import { customsVersion } from '../lib/market/world.ts';

// Regression tests for the money audit of 8 December 2026 (numeric scenarios s1…s11 of the read-only audit).
const delivery = { recipient: 'Anna Karimova', phone: '+998901234567', region: 'Ташкент', city: 'Ташкент', address: 'ул. Навои, 10', postalCode: '100000', comment: '' };
const product = (id, usd, boxed, extra = {}) => ({
  id, name: 'Item ' + id, brand: 'Nike', category: 'Обувь', usd, weight: paddedWeight(boxed), boxedWeight: boxed, image: '/x.webp', variants: ['A'],
  sourceUrl: 'https://www.nike.com/t/' + id, country: 'США', shippingKnown: true, sourcePrice: usd, sourceCurrency: 'USD', sourceShipping: 0, sourceShippingUsd: 0, ...extra,
});
const sum = (values) => values.reduce((total, value) => total + value, 0);
const place = (state, key, { manual = false, now = 1001, config = tariff } = {}) =>
  checkoutCart(state, key, cartSignature(state.cart), false, now, customsVersion, delivery, undefined, undefined, config, undefined, undefined, undefined, undefined, manual);
/** One $120 item, no guarantee, checked out and paid; then bought, received, inspected and weighed heavier than quoted. */
function weighedHeavy({ manual }) {
  let s = addToCart(blank(), product('a', 120, 0.6), 'A', 1000);
  s = setCartServices(s, s.cart[0].id, []);
  s = renewCart({ ...s, cartCustoms: { outsideUsed: false, help: false } }, 1000);
  s = place(s, 'k7', { manual });
  s = manual ? confirmDemoBatchPayment(s, 'k7', pendingBatchPaymentAmount(s, 'k7'), 1002, true) : confirmDemoPayment(s, s.orders[0].id, 1002);
  const id = s.orders[0].id;
  s = advanceOrder(s, id, 0, 1003); s = advanceOrder(s, id, 1, 1004);
  s = inspectWarehouseOrder(s, id, { condition: 'ok', quantityReceived: 1, notes: '', services: [], packageGroup: '' }, 1005);
  s = receiveOrder(s, id, [2.4, 40, 30, 20], 1006);
  return { s, id };
}

test('1: an approved weighing доплата on an order the operator reconciles is invoiced and holds the order until paid', () => {
  let { s, id } = weighedHeavy({ manual: true });
  const before = s.orders[0], extra = before.settlement.extra, paid = before.payment.amount;
  assert.ok(extra > 0);
  s = approveExtra(s, id, extra, 1007);
  s = setParcel(s, id, 'DHL', 'TRK1', 'W', 1008);
  let o = s.orders[0];
  const [charge] = o.extraCharges;
  assert.deepEqual([charge.status, charge.amount, charge.goods, charge.settles], ['pending', extra, false, 'shipping']);
  // Not paid yet: the order does not move on; the customer's total shows the доплата once, the books do not count it.
  assert.throws(() => advanceOrder(s, id, 3, 1009), /недоступен/);
  assert.equal(orderPayable(o), paid);
  assert.equal(orderCustomerTotal(o), paid + extra);
  assert.equal(orderFinance(o, 'u').delivery, before.quote.shipping + before.quote.reserve + (before.quote.deliveryMargin ?? 0));
  // The operator records the payment: the order moves on and every figure says the same.
  s = payExtraCharge(s, id, charge.id, extra, 1010, true);
  s = advanceOrder(s, id, 3, 1011);
  o = s.orders[0];
  assert.equal(o.status, 4);
  assert.equal(orderPayable(o), paid + extra);
  assert.equal(orderCustomerTotal(o), paid + extra);
  const books = orderFinance(o, 'u'), first = orderFinance(before, 'u');
  assert.equal(books.delivery, o.settlement.shipping + (o.quote.deliveryMargin ?? 0));
  assert.equal(books.goods, first.goods, 'a доплата for delivery is never goods');
  assert.equal(books.payable, paid + extra);
  const payments = syncOrderLedger(o, 'u', { balanceEntries: s.entries }).filter((entry) => entry.kind === 'customer_payment');
  assert.equal(sum(payments.map((entry) => entry.amountUzs)), books.payable);
});

test('1: the operator can waive the доплата by withdrawing its invoice; Atlas then books only what it received', () => {
  let { s, id } = weighedHeavy({ manual: true });
  const extra = s.orders[0].settlement.extra, paid = s.orders[0].payment.amount;
  s = approveExtra(s, id, extra, 1007);
  s = cancelExtraCharge(s, id, s.orders[0].extraCharges[0].id, 1008);
  s = setParcel(s, id, 'DHL', 'TRK1', 'W', 1009);
  s = advanceOrder(s, id, 3, 1010);
  const o = s.orders[0];
  assert.equal(o.status, 4);
  assert.equal(orderCustomerTotal(o), paid);
  assert.equal(orderFinance(o, 'u').delivery, o.settlement.shipping - extra + (o.quote.deliveryMargin ?? 0));
});

test('1: on an order the customer pays in Atlas, "Доплатить" records the payment on the invoice at once', () => {
  let { s, id } = weighedHeavy({ manual: false });
  const extra = s.orders[0].settlement.extra, paid = s.orders[0].payment.amount;
  s = approveExtra(s, id, extra, 1007);
  const o = s.orders[0], [charge] = o.extraCharges;
  assert.deepEqual([charge.status, charge.settles, charge.paidAt], ['paid', 'shipping', 1007]);
  const entry = s.entries.find((item) => item.id === 'extra-charge:' + charge.id);
  assert.deepEqual([entry.debit, entry.credit, entry.amount], ['demo-provider', 'order-funds', extra]);
  assert.equal(o.history.at(-1).code, 'extra-charge-paid');
  assert.equal(orderPayable(o), paid + extra);
  assert.equal(orderCustomerTotal(o), paid + extra);
  assert.equal(cancelRefundAmount(s, o), paid + extra);
  assert.equal(advanceOrder(setParcel(s, id, 'DHL', 'TRK1', 'W', 1008), id, 3, 1009).orders[0].status, 4);
  // Approving again changes nothing.
  assert.equal(approveExtra(s, id, extra, 1010), s);
});

test('1: a pay-on-delivery order takes the approved доплата into its receipt bill, with no invoice', () => {
  let s = addToCart(blank(), product('a', 120, 0.6), 'A', 1000);
  s = setCartServices(s, s.cart[0].id, []);
  s = renewCart({ ...s, cartCustoms: { outsideUsed: false, help: false } }, 1000);
  s = place(s, 'cod', { manual: true });
  const id = s.orders[0].id, due = pendingBatchPaymentAmount(s, 'cod');
  s = setBatchPaymentOnReceipt(s, id, 'cod', due, true, 1002);
  s = advanceOrder(s, id, 0, 1003); s = advanceOrder(s, id, 1, 1004);
  s = inspectWarehouseOrder(s, id, { condition: 'ok', quantityReceived: 1, notes: '', services: [], packageGroup: '' }, 1005);
  s = receiveOrder(s, id, [2.4, 40, 30, 20], 1006);
  const extra = s.orders[0].settlement.extra;
  s = approveExtra(s, id, extra, 1007);
  assert.equal(s.orders[0].extraCharges, undefined);
  assert.equal(pendingBatchPaymentAmount(s, 'cod'), due + extra);
  assert.equal(orderCustomerTotal(s.orders[0]), due + extra);
});

test('1: an approved duty доплата is invoiced too; the order total no longer misses it', () => {
  const now = Date.UTC(2026, 11, 8, 12);
  let s = setCartCustoms(addToCart(blank(), product('d', 450, 1.2), 'A', now), { outsideUsed: false, help: true }, now);
  const customs = cartCustomsEstimate(s, tariff, { name: 'Anna Karimova' }, s.cartCustoms, now);
  s = checkoutCart(s, 'duty', cartSignature(s.cart), false, now, customsVersion, undefined, undefined, undefined, tariff, customs, Math.ceil(customs.estimateUsd * tariff.fx));
  const id = s.orders[0].id;
  s = confirmDemoPayment(s, id, now);
  s = { ...s, orders: s.orders.map((o) => ({ ...o, status: 4, transitStage: 'tashkent' })) };
  s = confirmCustomsDuty(s, id, 60, now);
  const extra = s.orders[0].customsSettlement.extra, paid = s.orders[0].payment.amount;
  assert.ok(extra > 0);
  s = approveCustomsExtra(s, id, extra, now);
  const o = s.orders[0];
  assert.deepEqual([o.extraCharges[0].settles, o.extraCharges[0].status], ['customs', 'paid']);
  assert.equal(orderPayable(o), paid + extra);
  assert.equal(orderCustomerTotal(o), paid + extra);
  assert.equal(advanceOrder(s, id, 6, now).orders[0].status, 5);
});

test('1: an approval from before invoices, billed later by an operator invoice not for the goods, is counted once', () => {
  let { s, id } = weighedHeavy({ manual: true });
  const o0 = s.orders[0], extra = o0.settlement.extra, paid = o0.payment.amount;
  // Saved before 8.12.2026: approved, nothing billed.
  s = { ...s, orders: [{ ...o0, extraApproved: true }] };
  assert.equal(orderCustomerTotal(s.orders[0]), paid + extra);
  const usd = Math.round(extra / o0.quote.fx * 100) / 100;
  s = applyOperatorInvoice(s, id, usd);
  const o = s.orders[0], invoice = o.extraCharges[0].amount;
  const books = orderFinance(o, 'u'), first = orderFinance(o0, 'u');
  assert.equal(books.goods, first.goods, 'not goods');
  assert.equal(books.delivery, o.settlement.shipping - extra + Math.min(extra, invoice) + (o.quote.deliveryMargin ?? 0));
  assert.equal(orderCustomerTotal(o), paid + invoice + Math.max(0, extra - invoice), 'what the customer paid, plus nothing twice');
});

function applyOperatorInvoice(state, id, usd) {
  const order = state.orders.find((item) => item.id === id);
  const amount = Math.ceil(usd * order.quote.fx);
  const charge = { id: 'EXT-OLD00001', amount, amountUsd: usd, reason: 'Доплата за вес после взвешивания', status: 'paid', requestedAt: 1010, paidAt: 1011, goods: false };
  return { ...state, orders: state.orders.map((item) => item.id === id ? { ...item, extraCharges: [charge] } : item) };
}

test('2: without the guarantee each order of a parcel claims for its own share of the weight, not the whole box', () => {
  let s = blank();
  for (const id of ['a', 'b', 'c']) s = addToCart(s, product(id, 50, 1.5), 'A', 1000);
  for (const line of s.cart) s = setCartServices(s, line.id, []);
  s = renewCart({ ...s, cartCustoms: { outsideUsed: false, help: false } }, 1000);
  s = place(s, 'k1');
  const ids = s.orders.map((o) => o.id);
  for (const id of ids) {
    s = confirmDemoPayment(s, id, 1002); s = advanceOrder(s, id, 0, 1003); s = advanceOrder(s, id, 1, 1004);
    s = inspectWarehouseOrder(s, id, { condition: 'ok', quantityReceived: 1, notes: '', services: [], packageGroup: '' }, 1005);
  }
  s = receiveOrder(s, ids[0], [4.8, 30, 20, 15], 1006);
  for (const id of ids) { s = setParcel(s, id, 'DHL', 'TRK123', 'W1', 1007); s = advanceOrder(s, id, 3, 1008); }
  const parcelKg = s.orders[0].settlement.chargeableWeight;
  assert.equal(parcelKg, 4.8);
  assert.deepEqual(s.orders.map((o) => orderChargeableWeight(o)), [1.6, 1.6, 1.6]);
  const limits = ids.map((id) => reportParcelClaim(s, id, 'loss', 'Посылка утеряна перевозчиком полностью', 2000).orders.find((o) => o.id === id).claims[0].limit);
  // $15 per kg of the parcel in all: 3 × 287 760 = 863 280, not 3 × 599 500.
  assert.deepEqual(limits, ids.map(() => Math.round(15 * 1.6 * tariff.fx)));
  assert.equal(sum(limits), Math.round(15 * parcelKg * tariff.fx));
  // An order weighed alone still claims for its whole weighing.
  assert.equal(orderChargeableWeight({ quote: { weight: 1 }, settlement: { chargeableWeight: 2.5, shipping: 1, parcelShipping: 1 } }), 2.5);
});

test('3: a manual order awaiting payment and a pay-on-delivery order use the month\'s allowance', () => {
  const now = Date.UTC(2026, 11, 8, 12);
  let s = saveDeliveryProfile(blank(), delivery, 'Дом', undefined, true);
  const profile = s.deliveryProfiles[0];
  const placeFor = (state, id, key) => {
    state = addToCart(state, product(id, 150, 1), 'A', now);
    const customs = cartCustomsEstimate(state, tariff, { profile }, undefined, now);
    const duty = customsDutySoum(customs, tariff.fx);
    return { customs, duty, next: checkoutCart(state, key, cartSignature(state.cart), false, now, customsVersion, undefined, profile.id, undefined, tariff, customs, duty, undefined, undefined, true) };
  };
  const first = placeFor(s, 'a', 'checkout-1');
  assert.equal(first.duty, 0, '$150 is within the $200 allowance');
  s = first.next;
  assert.equal(countsTowardAllowance(s.orders[0]), true, 'placed, waiting for the operator\'s payment mark');
  s = setBatchPaymentOnReceipt(s, s.orders[0].id, 'checkout-1', pendingBatchPaymentAmount(s, 'checkout-1'), true, now);
  assert.equal(countsTowardAllowance(s.orders[0]), true, 'paid on delivery');
  const second = placeFor(s, 'b', 'checkout-2');
  assert.equal(second.customs.atlasUsedUsd, 150);
  assert.equal(second.customs.dutiableUsd, 100);
  assert.ok(second.duty > 0, 'the second $150 of the month pays duty on the $100 over the allowance');
  // Still not counted: a cancelled order, and an unpaid one the customer pays in Atlas.
  assert.equal(countsTowardAllowance({ ...s.orders[0], cancelled: true }), false);
  assert.equal(countsTowardAllowance({ ...s.orders[0], manualCheckout: undefined, payment: { ...s.orders[0].payment, onReceipt: undefined } }), false);
});

/** Two lines of one Nike parcel ($80 and $20) with the contents photo and 10 extra photos at $5 each, paid with the order. */
function parcelWithServices({ manual = false } = {}) {
  let s = addToCart(blank(), product('a', 80, 1), 'A', 1000);
  s = addToCart(s, product('b', 20, 1), 'A', 1000);
  const ids = s.cart.map((line) => line.id);
  s = applyAction(s, actionSchema.parse({ type: 'cart-services', id: ids[0], ids, serviceIds: ['content-photo', 'detailed-photos'], serviceUnits: { 'detailed-photos': 10 } }), false);
  s = renewCart({ ...s, cartCustoms: { outsideUsed: false, help: false } }, 1000);
  s = place(s, 'k2', { manual });
  s = manual ? confirmDemoBatchPayment(s, 'k2', pendingBatchPaymentAmount(s, 'k2'), 1002, true) : s.orders.reduce((state, o) => confirmDemoPayment(state, o.id, 1002), s);
  const a = s.orders.find((o) => o.product.id === 'a'), b = s.orders.find((o) => o.product.id === 'b');
  return { s, a, b };
}
const atWarehouse = (s, id) => inspectWarehouseOrder(advanceOrder(advanceOrder(s, id, 0, 1004), id, 1, 1005), id, { condition: 'ok', quantityReceived: 1, notes: '', services: [], packageGroup: '' }, 1006);

test('4: a declined parcel service returns each live order its own share, never a cancelled sibling\'s again', () => {
  let { s, a, b } = parcelWithServices();
  const whole = 11 * Math.round(5 * tariff.fx);
  assert.equal(parcelServiceFeesOf(a.quote) + parcelServiceFeesOf(b.quote), whole);
  const request = a.warehouseServiceRequests.find((item) => item.serviceId === 'detailed-photos');
  assert.deepEqual(request.parcelOrderIds, [a.id, b.id]);
  const before = balanceOf(s);
  s = cancelOrder(s, b.id, 1003);
  const cancelRefund = balanceOf(s) - before;
  assert.equal(cancelRefund, b.quote.total, 'B\'s share of the services came back with the cancel');
  // B left the parcel's requests: A keeps them for its own share only.
  const kept = s.orders.find((o) => o.id === a.id).warehouseServiceRequests;
  assert.deepEqual(kept.map((item) => item.parcelOrderIds), [[a.id], [a.id]]);
  assert.equal(kept.reduce((total, item) => total + item.quotedAmount, 0), parcelServiceFeesOf(a.quote));
  s = atWarehouse(s, a.id);
  const at = balanceOf(s);
  for (const item of s.orders.find((o) => o.id === a.id).warehouseServiceRequests) s = declineWarehouseService(s, a.id, item.id, 'Склад не делает фото', 1007);
  assert.equal(balanceOf(s) - at, parcelServiceFeesOf(a.quote), 'A gets back what A paid, not the whole parcel');
  const books = orderFinance(s.orders.find((o) => o.id === a.id), 'u', s.orders);
  assert.equal(books.services, 0, 'never negative');
});

test('4: with both orders live, each gets its own share back and its books drop exactly that share', () => {
  let { s, a, b } = parcelWithServices();
  s = atWarehouse(atWarehouse(s, a.id), b.id);
  const balance = balanceOf(s);
  for (const item of s.orders.find((o) => o.id === a.id).warehouseServiceRequests) s = declineWarehouseService(s, a.id, item.id, 'Склад не делает фото', 1007);
  assert.equal(balanceOf(s) - balance, parcelServiceFeesOf(a.quote) + parcelServiceFeesOf(b.quote));
  const credits = s.entries.filter((entry) => entry.id.startsWith('service-refund:'));
  assert.deepEqual(new Set(credits.map((entry) => entry.orderId)), new Set([a.id, b.id]));
  assert.equal(sum(credits.filter((entry) => entry.orderId === b.id).map((entry) => entry.amount)), parcelServiceFeesOf(b.quote));
  const bAfter = s.orders.find((o) => o.id === b.id);
  assert.equal(bAfter.history.at(-1).code, 'service-declined', 'B\'s own history says its share came back');
  for (const order of s.orders) assert.equal(orderFinance(order, 'u', s.orders).services, 0);
});

test('4: when the order holding the parcel services is cancelled, they move to the order that remains', () => {
  let { s, a, b } = parcelWithServices();
  s = cancelOrder(s, a.id, 1003);
  const moved = s.orders.find((o) => o.id === b.id).warehouseServiceRequests;
  assert.deepEqual(moved.map((item) => [item.serviceId, item.status, item.parcelOrderIds]), [['content-photo', 'approved', [b.id]], ['detailed-photos', 'approved', [b.id]]]);
  assert.equal(moved.reduce((total, item) => total + item.quotedAmount, 0), parcelServiceFeesOf(b.quote));
  assert.deepEqual(s.orders.find((o) => o.id === a.id).warehouseServiceRequests, []);
  s = atWarehouse(s, b.id);
  // The paid services hold B back from weighing until the warehouse does or declines them.
  assert.equal(readyToWeigh(s.orders.find((o) => o.id === b.id)), false);
  const at = balanceOf(s);
  for (const item of moved) s = declineWarehouseService(s, b.id, item.id, 'Склад не делает фото', 1007);
  assert.equal(balanceOf(s) - at, parcelServiceFeesOf(b.quote));
  assert.equal(readyToWeigh(s.orders.find((o) => o.id === b.id)), true);
});

test('6: each eBay seller is its own store order and charges the delivery it states; one parcel still goes abroad', () => {
  const ebay = (id, usd, seller, ship) => product(id, usd, 0.5, { sourceUrl: 'https://www.ebay.com/itm/' + id, sourceSellerId: seller, sourceShipping: ship, sourceShippingUsd: ship, sourceShippingEstimated: false });
  let s = blank();
  s = addToCart(s, ebay('111', 40, 'sellerA', 25), 'A', 1000);
  s = addToCart(s, ebay('222', 40, 'sellerB', 18), 'A', 1000);
  s = addToCart(s, ebay('333', 40, 'sellerC', 12), 'A', 1000);
  assert.equal(new Set(s.cart.map(storeOrderKey)).size, 3);
  assert.equal(new Set(s.cart.map(storeParcelKey)).size, 1, 'the warehouse boxes the three packages together');
  assert.deepEqual(s.cart.map((line) => line.quote.sourceShipping), [25, 18, 12].map((usd) => Math.ceil(usd * tariff.fx)));
  assert.equal(sum(s.cart.map((line) => line.quote.sourceShipping)), Math.ceil(25 * tariff.fx) + Math.ceil(18 * tariff.fx) + Math.ceil(12 * tariff.fx));
  // Two listings of one seller are one store order; a free-shipping seller charges nothing.
  let same = addToCart(blank(), ebay('444', 30, 'sellerD', 0), 'A', 1000);
  same = addToCart(same, ebay('555', 30, 'sellerD', 0), 'A', 1000);
  assert.deepEqual(same.cart.map((line) => line.quote.sourceShipping), [0, 0]);
  // A seller without a stated price takes the flat rule on its own subtotal, as any store order.
  const unknown = addToCart(blank(), ebay('666', 30, 'sellerE', 0), 'A', 1000);
  const flat = addToCart(blank(), { ...unknown.cart[0].product, sourceShippingEstimated: true }, 'A', 1000);
  assert.equal(flat.cart[0].quote.sourceShipping, Math.ceil(7.99 * tariff.fx));
  // An ordinary store (no seller) keeps one store order with its own rule (15.12.2026: Nike, $5 under $50).
  let nike = addToCart(blank(), product('n1', 30, 0.5), 'A', 1000);
  assert.equal(sum(nike.cart.map((line) => line.quote.sourceShipping)), Math.ceil(5 * tariff.fx));
  nike = addToCart(nike, product('n2', 30, 0.5), 'A', 1000);
  assert.equal(sum(nike.cart.map((line) => line.quote.sourceShipping)), 0);
});

/** A $450 order with the duty prepaid through Atlas and VAT, paid. */
function dutyOrder() {
  const now = Date.UTC(2026, 11, 8, 12);
  let s = setCartCustoms(addToCart(blank(), product('d', 450, 1.2), 'A', now), { outsideUsed: false, help: true }, now);
  const customs = cartCustomsEstimate(s, tariff, { name: 'Anna Karimova' }, s.cartCustoms, now);
  s = checkoutCart(s, 'k9', cartSignature(s.cart), false, now, customsVersion, undefined, undefined, undefined, tariff, customs, customsDutySoum(customs, tariff.fx));
  return { s: confirmDemoPayment(s, s.orders[0].id, now), now };
}

test('7: the books, the invoice, the CSV and the obligations carry the prepaid duty and the VAT', () => {
  const { s, now } = dutyOrder();
  const o = s.orders[0], f = orderFinance(o, 'u');
  assert.ok(o.quote.customsDuty > 0 && o.quote.vat > 0);
  assert.deepEqual([f.customsAdvance, f.vat], [o.quote.customsDuty, o.quote.vat]);
  const lines = feeLines(o).map(([, kind, label, amount]) => ({ kind, label, amount }));
  const invoice = invoiceData(f, lines, { id: 'u' }, orderPayable(o), now);
  assert.equal(invoice.goods + invoice.services + invoice.delivery + invoice.customs + invoice.vat, invoice.total);
  assert.deepEqual([invoice.customs, invoice.vat], [o.quote.customsDuty, o.quote.vat]);
  assert.equal(invoice.split.transit + invoice.split.atlasIncome, invoice.total, 'every soum is transit or Atlas income');
  const owed = obligations([f], { [o.id]: '0' }, []).transitToStores;
  assert.deepEqual([owed.goods, owed.customsAdvance, owed.vat], [f.goods, o.quote.customsDuty, o.quote.vat]);
  const month = monthSummary(f.month, [f], [], 0.15);
  assert.deepEqual([month.transit.customsCharged, month.transit.vatCharged], [o.quote.customsDuty, o.quote.vat]);
  const csv = ordersCsv([f]).split('\r\n');
  assert.match(csv[0], /Резерв \(транзит\);Пошлина \(транзит\);НДС \(транзит\);Комиссия Atlas/);
  assert.ok(csv[1].includes(`;${f.reserve};${o.quote.customsDuty};${o.quote.vat};${f.commission};`));
});

test('7: after the assessment the books keep what customs charged; the rest went back to the balance', () => {
  let { s, now } = dutyOrder();
  const id = s.orders[0].id, duty = s.orders[0].quote.customsDuty;
  s = { ...s, orders: s.orders.map((o) => ({ ...o, status: 4, transitStage: 'tashkent' })) };
  s = confirmCustomsDuty(s, id, 10, now);
  assert.equal(orderFinance(s.orders[0], 'u').customsAdvance, Math.ceil(10 * tariff.fx));
  assert.equal(balanceOf(s), duty - Math.ceil(10 * tariff.fx));
});

test('7: the books row stores the duty and the VAT; rows written before migration 0028 read them from the snapshot', async () => {
  const h = routeHarness();
  const { s } = dutyOrder();
  const o = s.orders[0];
  await writeProjection(h.db, 'email:anna@x.uz', s, { now: Date.now() });
  const row = h.db.sqlite.prepare('SELECT customs_advance, vat FROM market_order_finance WHERE order_id=?').get(o.id);
  assert.deepEqual({ ...row }, { customs_advance: o.quote.customsDuty, vat: o.quote.vat });
  const { GET } = await h.route('app/api/finance/route.ts');
  const cookie = h.signIn({ userId: 'email:owner@atlas.test', email: 'owner@atlas.test' });
  const read = async () => (await (await h.call(GET, { url: '/api/finance?month=2026-12', cookie })).json()).orders.find((item) => item.orderId === o.id);
  assert.deepEqual([(await read()).customsAdvance, (await read()).vat], [o.quote.customsDuty, o.quote.vat]);
  h.db.sqlite.prepare('UPDATE market_order_finance SET customs_advance=NULL, vat=NULL WHERE order_id=?').run(o.id);
  const legacy = await read();
  assert.deepEqual([legacy.customsAdvance, legacy.vat], [o.checkoutSnapshot.customsAdvance, o.checkoutSnapshot.vat]);
});

test('7: service refunds and a paid доплата reach the auto journal; the invoice lines still add up', () => {
  let { s, a, b } = parcelWithServices();
  s = atWarehouse(atWarehouse(s, a.id), b.id);
  for (const item of s.orders.find((o) => o.id === a.id).warehouseServiceRequests) s = declineWarehouseService(s, a.id, item.id, 'Склад не делает фото', 1007);
  for (const order of s.orders) {
    const refunds = syncOrderLedger(order, 'u', { balanceEntries: s.entries }).filter((entry) => entry.kind === 'balance_refund' && entry.id.includes('-service-'));
    assert.equal(sum(refunds.map((entry) => entry.amountUzs)), parcelServiceFeesOf(order.quote), order.product.id);
  }
  // A paid weighing доплата is a delivery line on the invoice, so the lines add up to the invoice total.
  let heavy = weighedHeavy({ manual: false });
  heavy.s = approveExtra(heavy.s, heavy.id, heavy.s.orders[0].settlement.extra, 1007);
  const o = heavy.s.orders[0], f = orderFinance(o, 'u');
  const invoice = invoiceData(f, feeLines(o).map(([, kind, label, amount]) => ({ kind, label, amount })), { id: 'u' }, orderPayable(o));
  assert.equal(invoice.goods + invoice.services + invoice.delivery + invoice.customs + invoice.vat, invoice.total);
  assert.equal(invoice.split.transit + invoice.split.atlasIncome, invoice.total);
});

test('7: «Сборы Atlas» count the customs fee, the guarantee and the parcel services; the lines add up to the totals', () => {
  const { s } = dutyOrder();
  const { s: withServices } = parcelWithServices();
  const orders = [...s.orders, ...withServices.orders];
  const summary = summarizeSavedQuotes(orders);
  assert.equal(sum(summary.lines.map((line) => line.amount)), summary.quoteTotal);
  const own = (o) => o.quote.service + (o.quote.buyout ?? 0) + (o.quote.conversion ?? 0) + (o.quote.deliveryMargin ?? 0) + (o.quote.optionalServices ?? 0)
    - (o.quote.promoDiscount ?? 0) + (o.quote.customsHelp ?? 0) + serviceFeesOf(o.quote) + parcelServiceFeesOf(o.quote);
  assert.equal(summary.atlasFees, sum(orders.map(own)));
  assert.ok(summary.lines.find((line) => line.key === 'guarantee').amount > 0 || summary.lines.find((line) => line.key === 'parcel-services').amount > 0);
});

test('7: a CSV text cell never starts a formula; numbers stay numbers', () => {
  const csv = ledgerCsv([{ id: 'LED-1', kind: 'other_expense', amountUzs: 5000, occurredOn: '2026-12-08', counterparty: '+998901234567', note: '=HYPERLINK("http://x","y")', createdBy: '@op', createdAt: 1 }]);
  const row = csv.split('\r\n')[1];
  assert.ok(row.includes(";'+998901234567;"));
  assert.ok(row.includes(`"'=HYPERLINK(""http://x"",""y"")"`));
  assert.ok(row.includes(";'@op;"));
  assert.ok(row.includes(';5000;'));
  const negative = ordersCsv([{ ...orderFinance(dutyOrder().s.orders[0], 'u'), services: -1 }]).split('\r\n')[1];
  assert.ok(negative.includes(';-1;'), 'a negative amount is a number, not escaped text');
});

test('8: the catalog card prices like a new cart: the country tariff and the guarantee every parcel starts with', () => {
  const cartTotal = (p, config) => {
    let s = addToCart(blank(), p, 'A', 1000, config);
    s = renewCart({ ...s, cartCustoms: { outsideUsed: false, help: false } }, 1000, config);
    return orderBill(s.cart.reduce((total, line) => total + line.quote.total, 0)).total;
  };
  // Germany at $19.98/kg and a 12 % fee (s4: card 1 610 704 vs cart 1 712 978).
  const config = normalizePricing({ ...tariff, version: 'ov', countryOverrides: { 'Германия': { perKgUsd: 19.98, margin: 0.12 } } });
  const de = product('de', 80, 1.2, { country: 'Германия', sourceUrl: 'https://www.zalando.de/x' });
  assert.equal(dealQuote(de, config, []).costs.total, cartTotal(de, config));
  // A $16 adidas item: the guarantee's 25 000 minimum is in the card as in the cart (s: 579 795 vs 607 795).
  const adidas = product('ad', 16, 0.5, { brand: 'adidas', sourceUrl: 'https://www.adidas.com/us/x' });
  const card = dealQuote(adidas, tariff, []).costs;
  assert.ok(card.guarantee >= 25_000);
  assert.equal(card.total, cartTotal(adidas, tariff));
  // The card at the other speed (catalog-card.tsx costsAt) uses the same pricing.
  let standard = addToCart(blank(), adidas, 'A', 1000);
  standard = setCartDeliverySpeed({ ...standard, cartCustoms: { outsideUsed: false, help: false } }, 'standard', 1000);
  assert.equal(catalogCosts(adidas, 16, tariff, 'standard').total, orderBill(standard.cart[0].quote.total).total);
  // An eBay seller's stated delivery is in the card too.
  const ebayItem = product('e1', 40, 0.5, { sourceUrl: 'https://www.ebay.com/itm/1', sourceSellerId: 's1', sourceShippingUsd: 25, sourceShipping: 25, sourceShippingEstimated: false });
  assert.equal(dealQuote(ebayItem, tariff, []).costs.sourceShipping, Math.ceil(25 * tariff.fx));
  assert.equal(dealQuote(ebayItem, tariff, []).costs.total, cartTotal(ebayItem, tariff));
});

test('10: a later revision bump keeps the free store-delivery threshold an operator set; only the move to revision 8 resets it', () => {
  const saved = (revision) => upgradePricing(pricingSchema.parse({ ...tariff, revision, version: 'managed-1', storeShippingFreeFromUsd: 150 }));
  assert.equal(saved(8).storeShippingFreeFromUsd, 150);
  assert.equal(saved(8).revision, tariff.revision);
  assert.equal(saved(7).storeShippingFreeFromUsd, 100, 'revision 8 introduced the $100 threshold');
  assert.equal(saved(5).storeShippingFreeFromUsd, 100);
  assert.equal(saved(tariff.revision).storeShippingFreeFromUsd, 150);
});

test('11: a promo code\'s minimum is compared with the bill the customer sees, VAT included, duty apart', () => {
  let s = addToCart(blank(), product('p', 90, 1), 'A', 1000);
  s = renewCart({ ...s, cartCustoms: { outsideUsed: false, help: false } }, 1000);
  const net = s.cart[0].quote.total, shown = orderBill(net).total;
  assert.ok(shown > net);
  assert.equal(promoOrderSum(s.cart), shown);
  const minimum = { active: true, uses: 0, minOrder: shown };
  assert.equal(promoProblem(minimum, 1000, promoOrderSum(s.cart)), undefined, 'a bill of exactly the minimum qualifies');
  assert.equal(promoProblem({ ...minimum, minOrder: shown + 1 }, 1000, promoOrderSum(s.cart)), 'err_90');
  // A prepaid duty is not part of the sum the minimum looks at.
  const withDuty = [{ quote: { ...s.cart[0].quote, customsDuty: 50_000, total: net + 50_000 } }];
  assert.equal(promoOrderSum(withDuty), shown);
});
