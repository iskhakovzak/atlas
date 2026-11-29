import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareAction } from '../lib/market/actions-server.ts';
import { applyAction } from '../lib/market/actions.ts';
import { addToCart, blank, cartDeliverySpeed, cartSignature, customsHelpChosen, defaultDeliverySpeed, products, setCartCustoms, setCartDeliverySpeed, setCartServices, serviceFeesOf, tariff } from '../lib/market/domain.ts';
import { defaultPolicy } from '../lib/market/policy.ts';
import { recentCheckMs } from '../lib/market/cart-check.ts';
import { customsVersion } from '../lib/market/world.ts';
import { chipLength, commonSizePrefix, sizeHeading, withoutSizePrefix } from '../lib/market/variant-chips.ts';
import { calcCopy } from '../lib/market/calc-copy.ts';
import { cartCopy } from '../lib/market/customer-copy.ts';

// Owner, 29.11.2026: the moment an item goes into the cart, express delivery, "Atlas pays customs" and the safe-arrival
// guarantee are already chosen, on the server, so the totals it computes are the ones the customer sees.
const now = Date.now();
const nike = { ...products[0], id: 'nike-x', sourceUrl: 'https://www.nike.com/t/x', shippingKnown: true, sourceCheckedAt: now, country: 'США', boxedWeight: 0.8,
  sourcePrice: 99, sourceCurrency: 'USD', sourceShipping: 0, sourceShippingUsd: 0, sourceShippingCurrency: 'USD', sourceShippingEstimated: false };

test('a new cart line starts with express, "Atlas pays customs" and the guarantee, all priced by the server', () => {
  assert.equal(defaultDeliverySpeed, 'express');
  const s = applyAction(blank(), { type: 'cart-add', product: nike, variant: nike.variants[0] }, false, tariff);
  const [line] = s.cart;
  assert.equal(line.deliverySpeed, 'express');
  assert.equal(line.quote.deliverySpeed, 'express');
  assert.equal(cartDeliverySpeed(s.cart), 'express');
  assert.equal(customsHelpChosen(s), true);
  assert.equal(line.quote.customsHelp, Math.round(line.quote.merchandise * tariff.customsHelpFee));
  assert.deepEqual(line.requestedServiceIds, ['shipping-insurance']);
  assert.ok(serviceFeesOf(line.quote) >= 25_000);
});

test('choices the customer made stay: standard, "I pay myself", no guarantee', () => {
  let s = addToCart(blank(), nike, nike.variants[0], now);
  s = setCartDeliverySpeed(s, 'standard', now, tariff);
  s = setCartCustoms(s, { outsideUsed: false, help: false }, now, tariff);
  s = setCartServices(s, s.cart[0].id, [], tariff);
  s = addToCart(s, nike, nike.variants[1], now);
  assert.deepEqual(s.cart.map((line) => line.deliverySpeed), ['standard', 'standard']);
  assert.ok(s.cart.every((line) => line.quote.customsHelp === undefined));
  assert.ok(s.cart.every((line) => line.quote.serviceFees === undefined && line.requestedServiceIds.length === 0));
  // A choice remembered for next orders is kept in the next cart too.
  const remembered = addToCart({ ...blank(), customsPreference: { help: false } }, nike, nike.variants[0], now);
  assert.equal(remembered.cart[0].quote.customsHelp, undefined);
});

test('the server refuses a checkout whose $5 service fees differ from its own (err_37) and prices them again', async () => {
  let state = addToCart(blank(), nike, nike.variants[0], now, tariff);
  state = setCartServices(state, state.cart[0].id, ['shipping-insurance', 'fragile-handling'], tariff);
  const fee = Math.round(5 * tariff.fx);
  assert.deepEqual(state.cart[0].quote.parcelServiceFees, [{ id: 'fragile-handling', amount: fee }]);
  const cheap = { ...state, cart: state.cart.map((line) => ({ ...line, quote: { ...line.quote, total: line.quote.total - fee + 1, parcelServiceFees: [{ id: 'fragile-handling', amount: 1 }] } })) };
  const home = { recipient: 'Анна Каримова', phone: '+998 90 123 45 67', region: 'Ташкент', city: 'Ташкент', address: 'ул. Амира Темура, 1', postalCode: '100000', comment: '' };
  const action = { type: 'checkout', key: 'fees-' + Math.random(), signature: cartSignature(cheap.cart), useBalance: false, expectedCredit: 0, consentVersion: customsVersion, delivery: home };
  const result = await prepareAction(cheap, action, { fetchProduct: async () => { throw Error('not asked'); }, pricing: tariff, policy: defaultPolicy, operator: false, now, recentCheckMs });
  assert.equal(result.refusal, 'err_37');
  assert.deepEqual(result.next.cart[0].quote.parcelServiceFees, [{ id: 'fragile-handling', amount: fee }]);
  assert.equal(result.next.orders.length, 0);
});

test('size chips show their whole label: one size system is named once, the column fits the longest label', () => {
  assert.equal(commonSizePrefix(['US 6', 'US 6.5', 'US 10.5']), 'US');
  assert.equal(commonSizePrefix(['US 6', 'EU 40']), undefined);
  assert.equal(commonSizePrefix(['S', 'M', 'L']), undefined);
  assert.equal(commonSizePrefix(['US 6']), undefined, 'a single size keeps its label');
  assert.equal(withoutSizePrefix('US 10.5', 'US'), '10.5');
  assert.equal(withoutSizePrefix('M', 'US'), 'M');
  assert.equal(sizeHeading('Размер', 'US'), 'Размер · US');
  assert.equal(sizeHeading('O‘lcham', 'US'), 'O‘lcham · US');
  assert.equal(sizeHeading('Size · US', 'US'), 'Size · US', 'a heading that names it already is left alone');
  assert.equal(chipLength(['6', '6.5', '10.5']), 4);
  assert.equal(chipLength(['x'.repeat(40)]), 24);
  // The picker's CSS sizes the columns by that length and no longer cuts a label with an ellipsis.
  const css = fs.readFileSync(new URL('../app/styles/link-pages.css', import.meta.url), 'utf8');
  assert.match(css, /\.lo-page \.variant-options\.vp-chips \{[^}]*var\(--vp-chip-ch/);
  assert.match(css, /\.lo-page \.variant-options\.vp-chips button > span \{ overflow: visible; text-overflow: clip; \}/);
  const picker = fs.readFileSync(new URL('../app/global-link-order.tsx', import.meta.url), 'utf8');
  assert.equal((picker.match(/"--vp-chip-ch"/g) ?? []).length >= 4, true, 'every chip row sets its column width');
});

test('the summary shows «Сервис Atlas» as one line: no commission note under it, in any language', () => {
  for (const locale of ['ru', 'uz', 'oz', 'en']) {
    assert.equal(calcCopy[locale].lines.serviceNote, undefined);
    assert.equal(calcCopy[locale].lines.serviceNoteCustoms, undefined);
  }
  const summary = fs.readFileSync(new URL('../app/calc-summary.tsx', import.meta.url), 'utf8');
  assert.match(summary, /<SummaryLine label=\{c\.lines\.service\} amount=\{service\} locale=\{locale\} help=\{c\.feeHelp\(fee\)\}/);
  const review = fs.readFileSync(new URL('../app/checkout-view.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(review, /serviceNote/);
});

test('the parcel services copy says they are in the order total (ru, uz, oz, en)', () => {
  assert.match(cartCopy.ru.services.hint, /входят в сумму заказа/);
  assert.match(cartCopy.uz.services.hint, /buyurtma summasiga kiradi/);
  assert.match(cartCopy.oz.services.hint, /буюртма суммасига киради/);
  assert.match(cartCopy.en.services.hint, /part of the order total/);
  for (const locale of ['ru', 'uz', 'oz', 'en']) assert.doesNotMatch(cartCopy[locale].services.hint, /не входят|kirmaydi|not part/);
});
