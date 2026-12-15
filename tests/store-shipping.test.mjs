import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction } from '../lib/market/actions.ts';
import { addToCart, blank, changeQuantity, checkoutCart, cartSignature, confirmStoreShipping, holdOf, orderBill, pricingSchema, products, storeOrderShipping, storeOrderShippingUsd, storeParcelKey, storeShippingRule, tariff, totalOf, upgradePricing, withoutCustomsHelp } from '../lib/market/domain.ts';
import { customsVersion } from '../lib/market/world.ts';
import { dealQuote } from '../lib/market/deals.ts';

const fx = tariff.fx;
const charge = Math.ceil(7.99 * fx);
const item = (id, usd, overrides = {}) => ({
  ...products[0], id, name: id, usd, variants: ['One'], country: 'США', boxedWeight: 0.4, weight: 1,
  sourceUrl: `https://www.amazon.com/dp/${id}`, sourcePrice: usd, sourceCurrency: 'USD',
  sourceShipping: 10, sourceShippingUsd: 10, sourceShippingCurrency: 'USD', sourceShippingEstimated: true, shippingKnown: true,
  ...overrides,
});
const charged = (state) => state.cart.reduce((sum, entry) => sum + (entry.quote.sourceShipping ?? 0), 0);
const place = state => checkoutCart(state, 'flat', cartSignature(state.cart), false, 2, customsVersion);

test('the displayed amount until free delivery uses the same cents as the store charge', () => {
  assert.deepEqual(storeOrderShipping(12 + 18 + 29 + 40.99), { remainingUsd: 0.01, chargeUsd: 7.99 });
  assert.deepEqual(storeOrderShipping(4 * 25), { remainingUsd: 0, chargeUsd: 0 });
});

test('flat store delivery is 7.99 USD below 100 USD, including with older imported estimates', () => {
  for (const [usd, expected] of [[12, charge], [99.99, charge], [100, 0], [100.01, 0]]) {
    const state = addToCart(blank(), item('socks', usd), 'One', 1);
    assert.equal(charged(state), expected);
    assert.equal(holdOf(state.cart), 0);
    assert.equal(state.cart[0].quote.storeShippingFixed, true);
    assert.equal(dealQuote(item('socks', usd), tariff).costs.sourceShipping, expected);
  }
});

test('the fixed customer tariff applies even if the store states a price', () => {
  for (const [usd, expected] of [[50, charge], [100, 0], [300, 0]]) {
    const known = item('tv', usd, { sourceShippingUsd: 25, sourceShipping: 25, sourceShippingEstimated: false });
    assert.equal(charged(addToCart(blank(), known, 'One', 1)), expected);
  }
});

test('one store order pays exactly one delivery charge until its merchandise reaches 100 USD', () => {
  let state = addToCart(blank(), item('cap', 20), 'One', 1);
  state = addToCart(state, item('belt', 20), 'One', 1);
  assert.equal(charged(state), charge);
  assert.ok(state.cart.every(entry => entry.quote.sourceShipping > 0));
  state = addToCart(state, item('scarf', 60), 'One', 1);
  assert.equal(charged(state), 0);
  state = applyAction(state, { type: 'cart-remove', id: state.cart[2].id }, false);
  assert.equal(charged(state), charge);
});

test('quantity counts toward the threshold once for a store order', () => {
  let state = addToCart(blank(), item('tee', 35), 'One', 1);
  state = changeQuantity(state, state.cart[0].id, 2, 1);
  assert.equal(charged(state), charge);
  state = changeQuantity(state, state.cart[0].id, 3, 1);
  assert.equal(charged(state), 0);
});

test('items saved for later do not waive shipping on the selected items', () => {
  let state = addToCart(blank(), item('cap', 40), 'One', 1);
  state = addToCart(state, item('belt', 60), 'One', 1);
  assert.equal(charged(state), 0);
  state = applyAction(state, { type: 'cart-select', ids: [state.cart[1].id], selected: false }, false);
  assert.equal(state.cart[0].quote.sourceShipping, charge);
  assert.equal(place(state).orders[0].quote.sourceShipping, charge);
});

test('different stores and dispatch countries count as separate store orders', () => {
  let state = addToCart(blank(), item('cap', 40), 'One', 1);
  state = addToCart(state, item('mug', 40, { sourceUrl: 'https://www.walmart.com/ip/mug' }), 'One', 1);
  state = addToCart(state, item('pen', 40, { country: 'Германия' }), 'One', 1);
  assert.equal(charged(state), 3 * charge);
});

test('revision 8 updates older tariff rows and keeps subsequent operator settings', () => {
  const lower = { ...tariff, storeShippingFreeFromUsd: 50 };
  assert.equal(storeOrderShippingUsd(80, lower), 0);
  assert.equal(upgradePricing({ ...lower, revision: 7 }).storeShippingFreeFromUsd, 100);
  assert.equal(upgradePricing(lower).storeShippingFreeFromUsd, 50);
  const { storeShippingFreeFromUsd, ...withoutThreshold } = tariff;
  assert.equal(storeShippingFreeFromUsd, 100);
  assert.equal(pricingSchema.parse(withoutThreshold).storeShippingFreeFromUsd, 100);
});

test('checkout collects the flat delivery with the bill and applies VAT once to the invoice', () => {
  let state = addToCart(blank(), item('cap', 15), 'One', 1);
  state = addToCart(state, item('belt', 35), 'One', 1);
  // No duty on $50: the "Atlas pays customs" fee chosen by default comes off at checkout (withCustomsHelpFor).
  const net = totalOf(withoutCustomsHelp(state.cart));
  const orders = place(state).orders;
  assert.equal(orderBill(800_990).total, 897_109);
  assert.equal(orders.reduce((sum, order) => sum + order.quote.vat, 0), Math.round(net * 0.12));
  assert.equal(orders.reduce((sum, order) => sum + order.payment.amount, 0), net + Math.round(net * 0.12));
  assert.equal(orders.reduce((sum, order) => sum + order.quote.sourceShipping, 0), charge);
  assert.ok(orders.every(order => order.quote.storeShippingHold === undefined));
  const placed = place(state);
  assert.throws(() => confirmStoreShipping(placed, placed.orders[0].id, 20, 3));
});

test('historical store delivery reserves still settle from their original quote', () => {
  const placed = place(addToCart(blank(), item('cap', 15), 'One', 1));
  const [order] = placed.orders;
  const legacy = { ...placed, orders: [{ ...order, quote: { ...order.quote, storeShippingFixed: undefined, storeShippingHold: 10 * fx } }] };
  const cheaper = confirmStoreShipping(legacy, order.id, 4, 3).orders[0].storeShippingSettlement;
  assert.equal(cheaper.released, Math.ceil(10 * fx) - Math.ceil(4 * fx));
  const dearer = confirmStoreShipping(legacy, order.id, 14, 3).orders[0].storeShippingSettlement;
  assert.equal(dearer.extra, Math.ceil(14 * fx) - Math.ceil(10 * fx));
});

// Each store's own rule (owner, 15.12.2026, from the Pochtoy review), read from the stores' pages (lib/market/store-shipping.ts).
test('a listed US store charges its own delivery: always free, its own threshold, or never free', () => {
  const store = (url, usd, extra = {}) => item('x', usd, { sourceUrl: url, ...extra });
  // Zappos ships free at any total.
  assert.equal(charged(addToCart(blank(), store('https://www.zappos.com/p/boot', 12), 'One', 1)), 0);
  // Target: free from $35, $5.99 below.
  assert.equal(charged(addToCart(blank(), store('https://www.target.com/p/mug', 34.99), 'One', 1)), Math.ceil(5.99 * fx));
  assert.equal(charged(addToCart(blank(), store('https://www.target.com/p/mug', 35), 'One', 1)), 0);
  // Zara US charges every order, even above $100.
  assert.equal(charged(addToCart(blank(), store('https://www.zara.com/us/en/coat-p1.html', 150), 'One', 1)), Math.ceil(4.95 * fx));
  assert.deepEqual(storeOrderShipping(150, tariff, { sourceUrl: 'https://www.zara.com/us/en/coat-p1.html', country: 'США' }), { remainingUsd: null, chargeUsd: 4.95 });
  // The longest listed domain wins: Kate Spade Surprise is not Kate Spade.
  assert.deepEqual(storeShippingRule(tariff, { sourceUrl: 'https://surprise.katespade.com/products/bag' }), { freeFromUsd: 50, chargeUsd: 5, own: true });
  assert.deepEqual(storeShippingRule(tariff, { sourceUrl: 'https://www.katespade.com/products/bag' }), { freeFromUsd: 0, chargeUsd: 0, own: true });
  // The rule is for US addresses: the same store from another country, and an unlisted store, keep the operator's rule.
  assert.equal(charged(addToCart(blank(), store('https://www.zara.com/es/es/abrigo-p1.html', 150, { country: 'Испания' }), 'One', 1)), 0);
  assert.equal(storeShippingRule(tariff, { sourceUrl: 'https://www.amazon.com/dp/1' }).own, false);
  assert.equal(storeShippingRule({ ...tariff, storeShippingFreeFromUsd: 60 }, { sourceUrl: 'https://www.amazon.com/dp/1' }).freeFromUsd, 60);
});

test('brands that share one checkout are one store order and one parcel: Gap, Old Navy, Banana Republic, Athleta', () => {
  const gap = (id, host, usd) => item(id, usd, { sourceUrl: `https://${host}/browse/product.do?pid=${id}` });
  let state = addToCart(blank(), gap('tee', 'www.gap.com', 30), 'One', 1);
  assert.equal(charged(state), Math.ceil(7.5 * fx));
  state = addToCart(state, gap('jeans', 'oldnavy.gap.com', 25), 'One', 1);
  assert.equal(new Set(state.cart.map(storeParcelKey)).size, 1, 'one parcel, one 1 kg minimum');
  assert.equal(charged(state), 0, '$55 in one Gap Inc. bag passes its $50 threshold');
  state = addToCart(state, gap('top', 'athleta.gap.com', 10), 'One', 1);
  state = addToCart(state, gap('belt', 'bananarepublic.gap.com', 10), 'One', 1);
  assert.equal(new Set(state.cart.map(storeParcelKey)).size, 1);
  // Gap Factory is its own site and bag.
  state = addToCart(state, gap('hat', 'www.gapfactory.com', 10), 'One', 1);
  assert.equal(new Set(state.cart.map(storeParcelKey)).size, 2);
  // Carter's and OshKosh share one bag too.
  assert.equal(storeParcelKey({ id: 'a', product: { sourceUrl: 'https://www.oshkosh.com/p/1', country: 'США' } }), storeParcelKey({ id: 'b', product: { sourceUrl: 'https://www.carters.com/p/2', country: 'США' } }));
});
