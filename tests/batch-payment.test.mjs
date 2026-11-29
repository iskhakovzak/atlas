import test from 'node:test';
import assert from 'node:assert/strict';
import { addToCart, blank, cancelOrder, cartSignature, checkoutCart, confirmDemoPayment, orderBill, pendingBatchPayments, products, quote, stateSchema, tariff, totalOf, withoutCustomsHelp } from '../lib/market/domain.ts';
import { actionSchema, applyAction } from '../lib/market/actions.ts';
import { actionPermission } from '../lib/market/access.ts';
import { groupOrders, groupStageText } from '../lib/market/order-groups.ts';
import { customsVersion } from '../lib/market/world.ts';
import { purchaseOfferVersion } from '../lib/market/legal-toc.ts';
import { noticePanel } from '../lib/market/notice-panel.ts';
import { renderHistory, renderNotification } from '../lib/market/history-copy.ts';
import { checkoutBreakdownTotals } from '../lib/market/checkout-snapshot.ts';

const nike = { ...products[0], id: 'nike-1', sourceUrl: 'https://www.nike.com/t/shoe', country: 'США', shippingKnown: true };
const zara = { ...products[2], id: 'zara-1', sourceUrl: 'https://www.zara.com/es/en/p.html', country: 'Испания', shippingKnown: true };

function placed() {
  let s = addToCart(blank(), nike, nike.variants[0], 1000);
  s = addToCart(s, nike, nike.variants[1] ?? nike.variants[0], 1001);
  s = addToCart(s, zara, zara.variants[0], 1002);
  return checkoutCart(s, 'batch-pay', cartSignature(s.cart), false, 2000, customsVersion);
}
const act = (state, action) => applyAction(state, actionSchema.parse(action), false);
const total = (state) => pendingBatchPayments(state, 'batch-pay').reduce((sum, order) => sum + order.payment.amount, 0);

test('a checkout has one payment: the same id on every line, one card on the plate', () => {
  const state = placed();
  assert.ok(state.orders.length >= 2);
  const ids = new Set(state.orders.map((order) => order.payment.id));
  assert.equal(ids.size, 1);
  const [group] = groupOrders(state.orders);
  assert.deepEqual(group.payment, { id: [...ids][0], amount: total(state), lines: state.orders.length });
  // The payment counts once, not once per line.
  assert.equal(group.attention, 1);
  assert.equal(group.stage, 'attention');
  // Nothing is bought before the payment.
  assert.equal(groupStageText(group, 'ru').label, 'Ожидает оплаты');
  // The notifications panel asks for it once too.
  assert.deepEqual(noticePanel(state).action.map((entry) => entry.reason), ['payment']);
});

test('catalogue lines without a store link but of one brand and country share a parcel section', () => {
  const plain = { ...products[0], sourceUrl: undefined };
  let s = addToCart(blank(), plain, plain.variants[0], 1000);
  s = addToCart(s, plain, plain.variants[1] ?? plain.variants[0], 1001);
  s = checkoutCart(s, 'plain', cartSignature(s.cart), false, 2000, customsVersion);
  const [group] = groupOrders(s.orders);
  assert.equal(group.stores.length, 1);
  assert.equal(group.stores[0].models.length, 1);
  assert.equal(group.stores[0].models[0].orders.length, s.orders.length);
});

test('paying the checkout marks every line at once, with one notification', () => {
  const state = placed();
  const amount = total(state);
  assert.throws(() => act(state, { type: 'payment-demo-batch', batchId: 'batch-pay', amount: amount + 1 }), /Сумма изменилась/);
  const paid = act(state, { type: 'payment-demo-batch', batchId: 'batch-pay', amount });
  assert.ok(paid.orders.every((order) => order.payment.status === 'paid'));
  assert.ok(paid.orders.every((order) => order.history.at(-1).code === 'payment-recorded'));
  // Per-order ledger marks (the books are per order), never the customer's balance.
  for (const order of paid.orders) {
    const entry = paid.entries.find((item) => item.id === 'demo-payment:' + order.id);
    assert.deepEqual([entry.debit, entry.credit, entry.amount], ['demo-provider', 'order-funds', order.payment.amount]);
  }
  assert.equal(paid.notifications.filter((item) => item.code === 'payment-recorded').length, 1);
  // The stored text keeps the provider note; the customer reads a calm status and the next step.
  const recorded = paid.orders[0].history.at(-1);
  assert.match(recorded.text, /Платёжный провайдер/);
  assert.equal(renderHistory(recorded, 'ru'), 'Оплата отмечена.');
  assert.equal(renderHistory(recorded, 'en'), 'Payment recorded.');
  const notice = paid.notifications.find((item) => item.code === 'payment-recorded');
  assert.deepEqual(renderNotification(notice, 'ru'), { title: 'Оплата отмечена', message: 'Дальше — выкуп в магазине.' });
  assert.doesNotMatch(Object.values(renderNotification(notice, 'uz')).join(' '), /[а-яё]/i);
  // The checkout entry no longer repeats the provider note either.
  assert.doesNotMatch(renderHistory(paid.orders[0].history[0], 'ru'), /не подключена|не списывались/);
  const [group] = groupOrders(paid.orders);
  assert.equal(group.payment, undefined);
  assert.equal(group.attention, 0);
  assert.notEqual(groupStageText(group, 'ru').label, 'Ожидает оплаты');
  // Paying again changes nothing; an unknown checkout is refused.
  assert.equal(act(paid, { type: 'payment-demo-batch', batchId: 'batch-pay', amount }), paid);
  assert.throws(() => act(paid, { type: 'payment-demo-batch', batchId: 'other', amount: 0 }), /не найден/);
  // A customer action, like the single-line payment.
  assert.equal(actionPermission('payment-demo-batch'), undefined);
});

test('a cancelled line leaves the payment; a line paid on its own leaves the rest', () => {
  let state = placed();
  const [first, second] = state.orders;
  state = cancelOrder(state, first.id, 2100);
  assert.equal(pendingBatchPayments(state, 'batch-pay').some((order) => order.id === first.id), false);
  assert.equal(groupOrders(state.orders)[0].payment.lines, state.orders.length - 1);
  state = confirmDemoPayment(state, second.id, 2200);
  const rest = total(state);
  const paid = act(state, { type: 'payment-demo-batch', batchId: 'batch-pay', amount: rest });
  assert.ok(paid.orders.filter((order) => !order.cancelled).every((order) => order.payment.status === 'paid'));
  assert.equal(paid.orders.find((order) => order.id === first.id).payment.status, state.orders.find((order) => order.id === first.id).payment.status);
});

function checkoutForConfirmation() {
  const now = Date.now();
  let cart = addToCart(blank(), nike, nike.variants[0], now);
  cart = addToCart(cart, zara, zara.variants[0], now);
  // No duty here: the default "Atlas pays customs" fee comes off, as the cart shows it (withCustomsHelpFor).
  const payable = orderBill(totalOf(withoutCustomsHelp(cart.cart))).total;
  const action = {
    type: 'checkout',
    key: 'confirmed-purchase',
    signature: cartSignature(cart.cart),
    useBalance: false,
    expectedCredit: 0,
    consentVersion: customsVersion,
    delivery: { recipient: 'Test Customer', phone: '+998901234567', city: 'Ташкент', region: 'Ташкент', address: 'Test street, 15', postalCode: '100000', comment: '' },
    purchaseConfirmation: { version: purchaseOfferVersion, payable },
  };
  return { cart, action, now, payable };
}

test('checkout retains a dated purchase consent for the exact shares of one payment', () => {
  const { cart, action, now, payable } = checkoutForConfirmation();
  const checkedOut = act(cart, { ...action, purchaseConfirmation: { ...action.purchaseConfirmation, acceptedAt: 1 } });
  const restored = stateSchema.parse(JSON.parse(JSON.stringify(checkedOut)));
  assert.equal(restored.orders.length, 2);
  assert.equal(restored.orders.reduce((sum, order) => sum + order.purchaseConsent.payable, 0), payable);
  const acceptedAt = restored.orders[0].purchaseConsent.acceptedAt;
  assert.ok(acceptedAt >= now && acceptedAt <= Date.now());
  for (const order of restored.orders) {
    assert.deepEqual(order.purchaseConsent, { version: purchaseOfferVersion, acceptedAt, total: order.quote.total, payable: order.payment.amount });
    assert.equal(order.checkoutSnapshot.total, order.purchaseConsent.total);
    assert.equal(order.checkoutSnapshot.payable, order.purchaseConsent.payable);
    assert.equal(order.checkoutSnapshot.tariffVersion, order.quote.tariffVersion);
    assert.equal(checkoutBreakdownTotals(order.checkoutSnapshot).discrepancy, 0);
  }
  assert.equal(act(checkedOut, action), checkedOut);
  const demo = placed();
  const legacy = JSON.parse(JSON.stringify({ ...demo, orders: demo.orders.map(order => ({ ...order, checkoutSnapshot: undefined })) }));
  assert.ok(stateSchema.parse(legacy).orders.every((order) => order.purchaseConsent === undefined && order.checkoutSnapshot === undefined));
  const first = restored.orders[0];
  const paid = confirmDemoPayment(restored, first.id);
  assert.deepEqual(paid.orders[0].checkoutSnapshot, first.checkoutSnapshot);
  assert.deepEqual(cancelOrder(paid, first.id).orders[0].checkoutSnapshot, first.checkoutSnapshot);
});

test('a fractional optional-services setting rounds once before a whole-soum quote is stored', () => {
  const q = quote(10, 1, 1000, 1, 0, { ...tariff, optionalServices: 2.5 });
  const baseline = quote(10, 1, 1000, 1, 0, { ...tariff, optionalServices: 0 });
  assert.equal(q.optionalServices, 3);
  assert.equal(q.total, baseline.total + 3);
});

test('checkout refuses changes to the confirmed price or terms before creating orders', () => {
  const { cart, action, payable } = checkoutForConfirmation();
  assert.throws(() => act(cart, { ...action, purchaseConfirmation: { version: purchaseOfferVersion, payable: payable - 1 } }), { code: 'err_98' });
  assert.throws(() => act(cart, { ...action, purchaseConfirmation: { version: '2026-01-01', payable } }), { code: 'err_99' });
  assert.equal(cart.orders.length, 0);
  assert.equal(cart.checkoutKeys.length, 0);
  assert.equal(cart.entries.length, 0);
});
