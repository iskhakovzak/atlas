import test from 'node:test';
import assert from 'node:assert/strict';
import { addToCart, blank, setCartSelection, tariff } from '../lib/market/domain.ts';
import { allowanceMonth, cartCustomsEstimate, countsTowardAllowance, monthlyAllowance, monthlyUsedFor, productCustomsPreview, recipientKey } from '../lib/market/allowance.ts';
import { customsDutyUsd } from '../lib/market/customs.ts';

const now = new Date(2026, 9, 15, 12).getTime();
// A bought (status 1), paid order created this month unless stated otherwise.
const order = (id, usd, extra = {}) => ({
  id, product: { id, name: id, brand: '', category: 'Другое', usd, weight: 1, image: '', variants: [''] }, variant: '', quantity: 1,
  quote: { merchandise: usd * 12000, fx: 12000 }, status: 1, payment: { status: 'paid' }, createdAt: new Date(2026, 9, 3).getTime(), history: [], cancelled: false, balanceUsed: 0, ...extra,
});
const profile = (id, recipient, extra = {}) => ({ id, label: id, primary: false, recipient, phone: '+998 90 123 45 67', region: 'Ташкент', city: 'Ташкент', address: 'ул. Навои, 1', postalCode: '', comment: '', ...extra });

test('the monthly allowance is counted per person, by name, across addresses, for paid orders only', () => {
  const state = {
    ...blank(),
    deliveryProfiles: [profile('home', 'Анна Каримова', { primary: true }), profile('work', 'анна  каримова')],
    orders: [
      order('A', 120, { deliveryProfileId: 'home' }),
      order('B', 50, { deliveryProfileId: 'work' }),
      order('C', 70, { delivery: { recipient: 'Ольга Каримова', phone: '', region: '', city: '', address: '', postalCode: '', comment: '' } }),
      order('D', 500, { cancelled: true, deliveryProfileId: 'home' }),
      // Paid and still waiting to be bought: counts at once (owner, 12 October 2026).
      order('E', 300, { deliveryProfileId: 'home', status: 0 }),
      order('F', 400, { deliveryProfileId: 'home', payment: { status: 'pending' } }),
      order('I', 200, { deliveryProfileId: 'home', status: 0, payment: { status: 'refunded' } }),
      // Delivered (imported) in September: that month's allowance, not this one.
      order('G', 300, { deliveryProfileId: 'home', status: 5, createdAt: new Date(2026, 8, 2).getTime(), history: [{ at: new Date(2026, 8, 28).getTime(), text: 'Доставлен' }] }),
    ],
  };
  assert.deepEqual(monthlyAllowance(state, 12000, now).map(group => [group.name, group.usedUsd, group.orders]), [['Анна Каримова', 470, 3], ['Ольга Каримова', 70, 1]]);
  assert.equal(monthlyUsedFor(state, 'АННА КАРИМОВА', 12000, now), 470);
  assert.equal(monthlyUsedFor(state, 'Кто-то ещё', 12000, now), 0);
  assert.equal(recipientKey('  '), 'unknown');
  assert.deepEqual(['A', 'D', 'E', 'F', 'I'].map(id => countsTowardAllowance(state.orders.find(o => o.id === id))), [true, false, true, false, false]);
  // An old order without a payment record counts once bought.
  assert.deepEqual([0, 1].map(status => countsTowardAllowance(order('L', 1, { status, payment: undefined }))), [false, true]);
  assert.equal(allowanceMonth(state.orders.find(o => o.id === 'G'), now), '2026-09');
  // Bought in September but still on its way: imported this month at the earliest.
  assert.equal(allowanceMonth(order('H', 1, { createdAt: new Date(2026, 8, 20).getTime() }), now), '2026-10');
});

test('two people with the same name are told apart by their passports', () => {
  const state = {
    ...blank(),
    deliveryProfiles: [profile('a', 'Ali Valiyev'), profile('b', 'Ali Valiyev')],
    identityProfiles: [
      { documentId: 'd1', recipientProfileId: 'a', firstName: 'Ali', lastName: 'Valiyev', birthDate: '1990-01-01', passportMasked: 'AA ••• 1111', nationality: 'UZ', confirmedAt: 1 },
      { documentId: 'd2', recipientProfileId: 'b', firstName: 'Ali', lastName: 'Valiyev', birthDate: '1980-01-01', passportMasked: 'AB ••• 2222', nationality: 'UZ', confirmedAt: 1 },
    ],
    orders: [order('A', 150, { deliveryProfileId: 'a' })],
  };
  assert.equal(cartCustomsEstimate(state, tariff, { profile: state.deliveryProfiles[0] }, undefined, now).atlasUsedUsd, 150);
  assert.equal(cartCustomsEstimate(state, tariff, { profile: state.deliveryProfiles[1] }, undefined, now).atlasUsedUsd, 0);
});

test('customs is charged on the part above the allowance left; outside use and the help fee are separate', () => {
  const cart = [{ id: 'c', product: { usd: 1100 }, quantity: 1, quote: { total: 20_000_000 } }];
  const state = { ...blank(), cart, deliveryProfiles: [profile('a', 'Zarina Karimova')] };
  const who = { profile: state.deliveryProfiles[0] };
  const base = cartCustomsEstimate(state, tariff, who, undefined, now);
  assert.deepEqual([base.allowanceUsd, base.dutiableUsd, base.estimateUsd], [200, 900, 180], '$1 100 with the full $200 left: $900 is dutiable');
  const outside = cartCustomsEstimate(state, tariff, who, { outsideUsed: true, outsideUsd: 150, help: false }, now);
  assert.equal(outside.dutiableUsd, 1050);
  const unknown = cartCustomsEstimate(state, tariff, who, { outsideUsed: true, help: false }, now);
  assert.deepEqual([unknown.outsideUnknown, unknown.dutiableUsd], [true, 1100], 'used elsewhere without an amount: the allowance counts as used up');
  // Since 5 October 2026 the fee is a line of the bill (4.98% of the cart, repriceCart); the record keeps its USD value.
  const helped = { ...state, cart: [{ ...cart[0], quote: { total: 20_996_000, customsHelp: 996_000 } }] };
  const help = cartCustomsEstimate(helped, tariff, who, { outsideUsed: false, help: true }, now);
  assert.deepEqual([help.helpRequested, help.helpFeeUsd], [true, Math.round(996_000 / tariff.fx * 100) / 100], 'the chosen fee in USD');
  const small = cartCustomsEstimate({ ...state, cart: [{ id: 'c', product: { usd: 120 }, quantity: 1, quote: { total: 2_000_000, customsHelp: 99_600 } }] }, tariff, who, { outsideUsed: false, help: true }, now);
  assert.deepEqual([small.dutiableUsd, small.estimateUsd, small.helpRequested], [0, 0, undefined], 'no duty: nothing for Atlas to pay, no request on record (owner, 7.10.2026)');
});

test('the duty is at least $2 for each kg of the whole parcel (owner, 7.10.2026)', () => {
  const state = (usd, weight) => ({ ...blank(), cart: [{ id: 'c', product: { usd }, quantity: 1, quote: { total: 1, weight } }], deliveryProfiles: [profile('a', 'Zarina Karimova')] });
  const estimate = (usd, weight) => cartCustomsEstimate(state(usd, weight), tariff, { profile: state(usd, weight).deliveryProfiles[0] }, undefined, now);
  // $250 with $200 left: $50 over, 20% of it is $10.
  const light = estimate(250, 4);
  assert.deepEqual([light.dutiableUsd, light.weightKg, light.estimateUsd], [50, 4, 10], '4 kg × $2 = $8 < $10: the rate wins');
  assert.equal(estimate(250, 10).estimateUsd, 20, '10 kg × $2 = $20 > $10: the weight of the whole parcel wins');
  assert.equal(estimate(250, 40).estimateUsd, 80);
  assert.equal(estimate(150, 40).estimateUsd, 0, 'within the allowance: no duty however heavy');
  // Carts saved without a weight keep the rate alone.
  assert.equal(cartCustomsEstimate({ ...blank(), cart: [{ id: 'c', product: { usd: 250 }, quantity: 1, quote: { total: 1 } }] }, tariff, { name: 'Zarina Karimova' }, undefined, now).estimateUsd, 10);
  assert.equal(customsDutyUsd({ excessUsd: 0, rate: 0.2, minimumPerKg: 2, weightKg: 50 }), 0);
  assert.equal(customsDutyUsd({ excessUsd: 33.33, rate: 0.2, minimumPerKg: 2 }), 6.67, 'no weight: the rate, rounded to the cent');
});

const previewPricing = { ...tariff, customsAllowanceUsd: 200, customsRate: 0.2, customsMinimumPerKg: 2 };
const previewProduct = (id, usd, boxedWeight = 0.2) => ({
  id, name: id, brand: 'Example', category: 'Другое', usd, weight: boxedWeight + 0.3, boxedWeight,
  image: '', variants: ['One'], country: 'США', sourceUrl: 'https://example.com/products/' + id,
});
const add = (state, product) => addToCart(state, product, 'One', now, previewPricing);

test('product duty is scoped to selected variants while the projected cart uses only selected items', () => {
  const existing = add(add(blank(), previewProduct('existing', 220)), previewProduct('later', 500));
  const state = setCartSelection(existing, [existing.cart[1].id], false, now, previewPricing);
  const product = previewProduct('new', 20);
  const standalone = add(blank(), product).cart;
  const preview = productCustomsPreview(state, previewPricing, standalone, now);
  const added = add(state, product);
  assert.equal(preview.product.valueUsd, 20);
  assert.equal(preview.product.estimateUsd, 0);
  assert.equal(preview.cartAfterAdd.valueUsd, 240);
  assert.equal(preview.cartAfterAdd.estimateUsd, 8);
  assert.deepEqual(preview.cartAfterAdd, cartCustomsEstimate(added, previewPricing, {}, { outsideUsed: false, help: false }, now));
});

test('crossing the allowance shares shipment weight and adding an identical deferred option keeps it out of checkout', () => {
  const small = previewProduct('new', 10);
  const standalone = add(blank(), small).cart;
  const state = add(blank(), previewProduct('existing', 195));
  const crossing = productCustomsPreview(state, previewPricing, standalone, now);
  assert.equal(crossing.product.estimateUsd, 0);
  assert.deepEqual([crossing.cartAfterAdd.dutiableUsd, crossing.cartAfterAdd.weightKg, crossing.cartAfterAdd.estimateUsd], [5, 1, 2]);

  const withBoth = add(state, small);
  const later = setCartSelection(withBoth, [withBoth.cart[1].id], false, now, previewPricing);
  assert.equal(productCustomsPreview(later, previewPricing, standalone, now).cartAfterAdd, null);
  assert.equal(productCustomsPreview(blank(), previewPricing, standalone, now).cartAfterAdd, null);
});

test('adding the same selected option refreshes its price and honors the saved recipient and external spending', () => {
  const existing = previewProduct('same', 70);
  const current = add(blank(), existing);
  const recipient = profile('qa', 'Зарина Каримова', { primary: true });
  const state = {
    ...current, deliveryProfiles: [recipient], orders: [order('existing-paid', 30, { deliveryProfileId: 'qa' })],
    cartCustoms: { outsideUsed: true, outsideUsd: 50, help: true },
  };
  const incoming = previewProduct('same', 75);
  const preview = productCustomsPreview(state, previewPricing, add(blank(), incoming).cart, now);
  assert.equal(preview.product.estimateUsd, 0);
  assert.equal(preview.product.atlasUsedUsd, 30);
  assert.equal(preview.product.outsideUsedUsd, 50);
  assert.equal(preview.cartAfterAdd.valueUsd, 150);
  assert.equal(preview.cartAfterAdd.estimateUsd, 6);
});

test('the cabinet meter gets each checkout as one piece, not its lines', () => {
  const day = (d) => new Date(2026, 9, d).getTime();
  const state = {
    ...blank(),
    deliveryProfiles: [profile('home', 'Анна Каримова', { primary: true })],
    orders: [
      order('A1', 120, { deliveryProfileId: 'home', batchId: 'b1', createdAt: day(4) }),
      order('A2', 80.5, { deliveryProfileId: 'home', batchId: 'b1', createdAt: day(3) }),
      order('B1', 40, { deliveryProfileId: 'home', createdAt: day(9) }),
      order('A3', 10, { deliveryProfileId: 'home', batchId: 'b1', cancelled: true }),
    ],
  };
  const [anna] = monthlyAllowance(state, 12000, now);
  assert.deepEqual(anna.parts, [{ id: 'batch:b1', usd: 200.5, at: day(3) }, { id: 'B1', usd: 40, at: day(9) }]);
  assert.equal(anna.orders, 3);
});
