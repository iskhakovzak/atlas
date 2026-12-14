import test from 'node:test';
import assert from 'node:assert/strict';
import { products, tariff, blank, addToCart, changeQuantity, setCartCustoms, cartSignature, checkoutCart, customsHelpDifference, orderBill, totalOf, balanceOf, canConfirmCustomsDuty, confirmDemoPayment, confirmCustomsDuty, approveCustomsExtra, advanceOrder, orderPayable, withCustomsHelpFor, customsHelpChosen, serviceFeesOf } from '../lib/market/domain.ts';
import { cartCustomsEstimate } from '../lib/market/allowance.ts';
import { orderFinance } from '../lib/market/finance.ts';
import { customsVersion } from '../lib/market/world.ts';

test('customs option shows the gross difference with VAT only on the fee in either direction', () => {
  assert.equal(customsHelpDifference(852652, 24992, 100368, false), 128359);
  assert.equal(customsHelpDifference(877644, 24992, 100368, true), 128359);
  assert.equal(customsHelpDifference(10004, 1, 3000, false), 3002);
  assert.equal(customsHelpDifference(10005, 1, 3000, true), 3002);
  assert.equal(customsHelpDifference(10005, 0, 3000, true), 3000);
});

const help = { outsideUsed: false, help: true }, none = { outsideUsed: false, help: false };
/** An account that asked to pay customs itself (remembered): its carts start without the fee. */
const selfPay = () => ({ ...blank(), customsPreference: { help: false } });

test('a new cart starts with "Atlas pays customs" on the server; a choice made or remembered otherwise stays (29.11.2026)', () => {
  const fresh = addToCart(blank(), products[0], products[0].variants[0], 1000);
  assert.equal(customsHelpChosen(fresh), true);
  assert.equal(fresh.cart[0].quote.customsHelp, Math.round(fresh.cart[0].quote.merchandise * 0.0498));
  // Remembered "I pay myself": no fee.
  assert.equal(addToCart(selfPay(), products[0], products[0].variants[0], 1000).cart[0].quote.customsHelp, undefined);
  // Chosen in this cart: kept when more is added.
  const mine = setCartCustoms(fresh, none, 2000, tariff);
  const more = addToCart(mine, products[1], products[1].variants[0], 3000);
  assert.equal(customsHelpChosen(more), false);
  assert.ok(more.cart.every((line) => line.quote.customsHelp === undefined));
});

test('"Atlas pays customs for me" adds 4.98% of the goods price (no delivery) to the bill at once, and comes off the same way', () => {
  const cart = addToCart(selfPay(), products[0], products[0].variants[0], 1000);
  const before = cart.cart[0].quote.total;
  const chosen = setCartCustoms(cart, help, 2000, tariff);
  const line = chosen.cart[0].quote;
  assert.equal(tariff.customsHelpFee, 0.0498);
  assert.equal(line.customsHelp, Math.round(line.merchandise * 0.0498));
  assert.equal(line.total, before + line.customsHelp);
  assert.notEqual(line.id, cart.cart[0].quote.id, 'a new quote: the signature the customer confirms changes with it');
  // Later cart changes keep the choice.
  const more = changeQuantity(chosen, chosen.cart[0].id, 2, 3000, tariff);
  assert.equal(more.cart[0].quote.customsHelp, Math.round(more.cart[0].quote.merchandise * 0.0498));
  const removed = setCartCustoms(more, none, 4000, tariff);
  assert.equal(removed.cart[0].quote.customsHelp, undefined);
  assert.equal(totalOf(removed.cart), totalOf(more.cart) - more.cart[0].quote.customsHelp);
});

test('no duty for the recipient: the chosen fee comes off at checkout, nothing is prepaid (owner, 7.10.2026)', () => {
  const chosen = setCartCustoms(addToCart(blank(), products[0], products[0].variants[0], 1000), help, 1000, tariff);
  assert.ok(chosen.cart[0].quote.customsHelp > 0, 'the cart line carries the fee while the choice stands');
  const customs = cartCustomsEstimate(chosen, tariff, { name: 'Zarina Karimova' }, chosen.cartCustoms, 2000);
  assert.equal(customs.estimateUsd, 0);
  assert.equal(customs.helpRequested, undefined);
  assert.deepEqual(withCustomsHelpFor(chosen.cart, customs, tariff.fx).map((line) => line.quote.customsHelp), [undefined]);
  const placed = checkoutCart(chosen, 'k1', cartSignature(chosen.cart), false, 2000, customsVersion, undefined, undefined, undefined, tariff, customs, 0);
  const order = placed.orders[0];
  assert.equal(order.quote.customsHelp, undefined);
  assert.equal(order.quote.customsDuty, undefined);
  assert.equal(order.payment.amount, orderBill(chosen.cart[0].quote.total - chosen.cart[0].quote.customsHelp).total);
  assert.ok(!order.history.some((entry) => entry.code === 'customs-help'));
  assert.equal(placed.cartCustoms, undefined, 'the choice belonged to that checkout');
});

test('"remember for next orders" carries the choice into the next cart; unticked, the account forgets it', () => {
  const remembered = setCartCustoms(addToCart(blank(), products[0], products[0].variants[0], 1000), { ...help, remember: true }, 1000, tariff);
  assert.deepEqual(remembered.customsPreference, { help: true });
  assert.equal(remembered.cartCustoms.remember, undefined, 'the flag is not kept in the cart');
  const customs = cartCustomsEstimate(remembered, tariff, { name: 'Zarina Karimova' }, remembered.cartCustoms, 2000);
  const placed = checkoutCart(remembered, 'r1', cartSignature(remembered.cart), false, 2000, customsVersion, undefined, undefined, undefined, tariff, customs, 0);
  const next = addToCart(placed, products[0], products[0].variants[0], 3000);
  assert.equal(next.cartCustoms, undefined);
  assert.ok(next.cart[0].quote.customsHelp > 0, 'the new cart starts with the remembered choice');
  const self = setCartCustoms(next, { ...none, remember: true }, 4000, tariff);
  assert.deepEqual(self.customsPreference, { help: false });
  assert.equal(self.cart[0].quote.customsHelp, undefined);
  const once = setCartCustoms(next, { ...none, remember: false }, 4000, tariff);
  assert.equal(once.customsPreference, undefined);
  const kept = setCartCustoms(next, none, 4000, tariff);
  assert.deepEqual(kept.customsPreference, { help: true }, 'an older client without the flag leaves the remembered choice as it is');
});

test('a cart whose lines do not match the customs choice is repriced before checkout', () => {
  // The lines carry the fee of the default choice; a cart that says "I pay myself" without repricing them is stale.
  const cart = addToCart(blank(), products[0], products[0].variants[0], 1000);
  const stale = { ...cart, cartCustoms: none };
  assert.throws(() => checkoutCart(stale, 'k2', cartSignature(stale.cart), false, 2000, customsVersion), /Корзина пересчитана/);
});

const now = Date.UTC(2026, 9, 5, 12);
/** Three pairs at $99 for one recipient: $297, $97 over the $200 allowance. */
function overAllowance(config = tariff) {
  const cart = setCartCustoms(addToCart(blank(), products[0], products[0].variants[0], now, config, 3), help, now, config);
  const customs = cartCustomsEstimate(cart, config, { name: 'Zarina Karimova' }, cart.cartCustoms, now);
  return { cart, customs, duty: Math.ceil(customs.estimateUsd * config.fx) };
}

test('the estimated duty is prepaid in the order amount, exactly as the confirmation step showed it', () => {
  const { cart, customs, duty } = overAllowance();
  assert.ok(duty > 0);
  assert.throws(() => checkoutCart(cart, 'd0', cartSignature(cart.cart), false, now, customsVersion, undefined, undefined, undefined, tariff, customs, duty - 1), /Пошлина пересчитана/);
  const placed = checkoutCart(cart, 'd1', cartSignature(cart.cart), false, now, customsVersion, undefined, undefined, undefined, tariff, customs, duty);
  const order = placed.orders[0];
  assert.equal(order.quote.customsDuty, duty);
  assert.equal(order.quote.total, orderBill(cart.cart[0].quote.total, duty).total);
  assert.equal(order.payment.amount, order.quote.total);
  assert.equal(order.quote.customsHelp, cart.cart[0].quote.customsHelp, 'with duty to pay, the fee stays');
  assert.ok(order.history.some((entry) => entry.text.includes('оплату таможни через Atlas')));
  const books = orderFinance(order, 'c');
  // The guarantee (on by default since 29.11.2026) is Atlas income too; the duty is not.
  assert.equal(books.services, order.quote.customsHelp + serviceFeesOf(order.quote), 'the duty is transit, not Atlas income');
  assert.equal(books.revenue, books.commission + books.delivery + books.fxGain + books.services);
});

test('customs charging less returns the rest to the balance; more waits for consent and blocks delivery', () => {
  const { cart, customs, duty } = overAllowance();
  const placed = checkoutCart(cart, 'd2', cartSignature(cart.cart), false, now, customsVersion, undefined, undefined, undefined, tariff, customs, duty);
  const id = placed.orders[0].id;
  // "Таможня" and "В Ташкенте" are physical stages: the open duty does not hold them back, only "Доставлен" (stage 7).
  const onTheWay = { ...placed, orders: placed.orders.map((o) => ({ ...o, status: 4 })) };
  assert.equal(advanceOrder(advanceOrder(onTheWay, id, 4), id, 5).orders[0].transitStage, 'tashkent');
  const paid = confirmDemoPayment(placed, id, now);
  const inTransit = { ...paid, orders: paid.orders.map((o) => ({ ...o, status: 4, transitStage: 'tashkent' })) };
  assert.throws(() => advanceOrder(inTransit, id, 6), /недоступен/, 'not delivered before the duty is settled');
  const lower = confirmCustomsDuty(inTransit, id, customs.estimateUsd / 2, now);
  assert.equal(lower.orders[0].customsSettlement.refund, duty - Math.ceil(customs.estimateUsd / 2 * tariff.fx));
  assert.equal(balanceOf(lower), lower.orders[0].customsSettlement.refund);
  assert.equal(advanceOrder(lower, id, 6).orders[0].status, 5);
  const higher = confirmCustomsDuty(inTransit, id, customs.estimateUsd + 10, now);
  const extra = higher.orders[0].customsSettlement.extra;
  assert.ok(extra > 0);
  assert.equal(balanceOf(higher), 0);
  assert.throws(() => advanceOrder(higher, id, 6));
  assert.throws(() => approveCustomsExtra(higher, id, extra + 1), /Сумма изменилась/);
  const approved = approveCustomsExtra(higher, id, extra, now);
  assert.equal(advanceOrder(approved, id, 6).orders[0].status, 5);
  // The approved доплата is billed on its own invoice, paid in Atlas with the approval (8.12.2026): the order sum carries it.
  assert.equal(orderPayable(approved.orders[0]), approved.orders[0].quote.total + extra);
  assert.deepEqual(approved.orders[0].extraCharges.map((charge) => [charge.settles, charge.status, charge.amount]), [['customs', 'paid', extra]]);
});

test('a store can waive the customs service fee without losing the duty advance and settlement', () => {
  const config = { ...tariff, customsHelpFee: 0 };
  const { cart, customs, duty } = overAllowance(config);
  const placed = checkoutCart(cart, 'zero-fee', cartSignature(cart.cart), false, now, customsVersion, undefined, undefined, undefined, config, customs, duty);
  const [o] = placed.orders;
  assert.equal(o.quote.customsHelp, 0);
  assert.equal(o.checkoutSnapshot.customsAdvance, duty);
  assert.equal(o.checkoutSnapshot.customsService, 0);
  assert.equal(canConfirmCustomsDuty(o), false);
  assert.throws(() => confirmCustomsDuty(placed, o.id, 0, now), /Сверка пошлины недоступна/);
  assert.equal(balanceOf(placed), 0);
  const paid = confirmDemoPayment(placed, o.id, now);
  assert.equal(canConfirmCustomsDuty(paid.orders[0]), true);
  const settled = confirmCustomsDuty(paid, o.id, 0, now);
  assert.equal(balanceOf(settled), duty);
  assert.equal(confirmCustomsDuty(settled, o.id, 0, now), settled);
});

test('a legacy order without recorded funds can store an assessment without issuing a fictitious refund', () => {
  const { cart, customs, duty } = overAllowance();
  const placed = checkoutCart(cart, 'legacy-duty', cartSignature(cart.cart), false, now, customsVersion, undefined, undefined, undefined, tariff, customs, duty);
  const order = { ...placed.orders[0], payment: undefined };
  const settled = confirmCustomsDuty({ ...placed, orders: [order] }, order.id, 0, now);
  assert.equal(settled.orders[0].customsSettlement.actual, 0);
  assert.equal(settled.orders[0].customsSettlement.refund, 0);
  assert.equal(balanceOf(settled), 0);
});
