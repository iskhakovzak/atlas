import test from 'node:test';
import assert from 'node:assert/strict';
import { ActionError, codedActionError, editorialShippingFor, prepareAction, staleRevision } from '../lib/market/actions-server.ts';
import { addToCart, blank, cartSignature, deliveryProfileSchema, holdOf, products, setCartCustoms, tariff } from '../lib/market/domain.ts';
import { z } from 'zod';
import { defaultPolicy } from '../lib/market/policy.ts';
import { initialCatalog } from '../lib/market/catalog-editor.ts';
import { communityCatalogProducts } from '../lib/market/community-deals.ts';
import { ManualEntryFallbackError, UnsupportedStoreError } from '../lib/importer/fetch.ts';
import { recentCheckMs } from '../lib/market/cart-check.ts';
import { customsVersion } from '../lib/market/world.ts';

// applyAction (checkout) reads the clock itself, so the fixtures work around the real time.
const now = Date.now();
const product = (id, price, overrides = {}) => ({
  ...products[0], id, name: id, usd: price, variants: ['Black · 9'], country: 'США', boxedWeight: 0.8, weight: 1.3,
  sourceUrl: `https://www.amazon.com/dp/${id}`, sourcePrice: price, sourceCurrency: 'USD', sourceVariantId: 'v9',
  sourceShipping: 10, sourceShippingUsd: 10, sourceShippingCurrency: 'USD', sourceShippingEstimated: true, shippingKnown: true,
  ...overrides,
});
const live = (price, overrides = {}) => ({ title: 'Item', price, currency: 'USD', variants: [{ id: 'v9', label: 'Black · 9', price, available: true }], warnings: [], ...overrides });
const home = { recipient: 'Анна Каримова', phone: '+998 90 123 45 67', region: 'Ташкент', city: 'Ташкент', address: 'ул. Амира Темура, 1', postalCode: '100000', comment: '' };
const checkout = (state) => ({ type: 'checkout', key: 'audit-' + Math.random(), signature: cartSignature(state.cart), useBalance: false, expectedCredit: 0, consentVersion: customsVersion, delivery: home });
const noFetch = async () => { throw Error('the store must not be asked'); };
const deps = (overrides = {}) => ({ fetchProduct: noFetch, pricing: tariff, policy: defaultPolicy, operator: false, now, recentCheckMs, ...overrides });
const down = async () => { throw new ManualEntryFallbackError('blocked', undefined, 'blocked'); };

test('(a) checkout after the store price changed: refused with err_35, the line marked and repriced, no order', async () => {
  const state = addToCart(blank(), product('a', 40), 'Black · 9', now, tariff);
  const result = await prepareAction(state, checkout(state), deps({ fetchProduct: async () => live(45) }));
  assert.equal(result.refusal, 'err_35');
  const [line] = result.next.cart;
  assert.deepEqual([line.priceChange.previousPrice, line.priceChange.price], [40, 45]);
  assert.equal(line.product.sourcePrice, 45);
  assert.ok(line.quote.total > state.cart[0].quote.total, 'the new store price is in the new total');
  assert.equal(result.next.orders.length, 0);
});

test('(b) only the 15-minute hold ran out with the same totals: the signature is renewed and the order is placed', async () => {
  const added = now - 20 * 60_000;
  const state = addToCart(blank(), product('b', 40, { sourceCheckedAt: now }), 'Black · 9', added, tariff);
  assert.ok(now >= state.cart[0].quote.expiresAt);
  const action = checkout(state), signature = action.signature;
  const result = await prepareAction(state, action, deps());
  assert.equal(result.refusal, undefined);
  assert.notEqual(action.signature, signature, 'the action carries the renewed signature');
  assert.equal(result.next.orders.length, 1);
  assert.equal(result.next.cart.length, 0);
});

test('(c) an expired quote that renews to other totals (same tariff version) is refused with err_37', async () => {
  const state = addToCart(blank(), product('c', 40, { sourceCheckedAt: now }), 'Black · 9', now - 20 * 60_000, tariff);
  const pricing = { ...tariff, fx: tariff.fx + 100 };
  const result = await prepareAction(state, checkout(state), deps({ pricing }));
  assert.equal(result.refusal, 'err_37');
  assert.equal(result.next.orders.length, 0);
  assert.notEqual(result.next.cart[0].quote.total, state.cart[0].quote.total, 'the cart shows the renewed total');
  assert.ok(result.next.cart[0].quote.expiresAt > now);
});

test('(d) a line priced under another tariff version is refused with err_37 and requoted', async () => {
  const state = addToCart(blank(), product('d', 40, { sourceCheckedAt: now }), 'Black · 9', now, tariff);
  const pricing = { ...tariff, version: tariff.version + '-next' };
  const result = await prepareAction(state, checkout(state), deps({ pricing }));
  assert.equal(result.refusal, 'err_37');
  assert.equal(result.next.cart[0].quote.tariffVersion, pricing.version);
  assert.equal(result.next.orders.length, 0);
});

test('(e) a customs-help choice the quotes do not carry is refused with err_37', async () => {
  // The lines carry the default "Atlas pays customs" fee (29.11.2026); a choice of "I pay myself" they do not reflect is refused.
  const base = addToCart(blank(), product('e', 40, { sourceCheckedAt: now }), 'Black · 9', now, tariff);
  assert.ok(base.cart.every((item) => item.quote.customsHelp));
  const state = { ...base, cartCustoms: { outsideUsed: false, help: false } };
  const result = await prepareAction(state, checkout(state), deps());
  assert.equal(result.refusal, 'err_37');
  assert.ok(result.next.cart.every((item) => item.quote.customsHelp === undefined));
  assert.equal(result.next.orders.length, 0);
});

test('(e2) "Atlas pays customs" with no duty: the balance pays the bill without the fee, the order carries none', async () => {
  const chosen = setCartCustoms(addToCart(blank(), product('e2', 40, { sourceCheckedAt: now }), 'Black · 9', now, tariff), { outsideUsed: false, help: true }, now, tariff);
  const fee = chosen.cart[0].quote.customsHelp;
  assert.ok(fee > 0);
  const state = { ...chosen, entries: [{ id: 'top-up', at: now, amount: 100_000_000, debit: 'cash', credit: 'customer-credit', description: 'test' }] };
  const billed = Math.round((chosen.cart[0].quote.total - fee) * 1.12);
  await assert.rejects(prepareAction(state, { ...checkout(state), useBalance: true, expectedCredit: billed + fee }, deps()), /Баланс изменился/, 'a credit counted with the fee is refused');
  const result = await prepareAction(state, { ...checkout(state), useBalance: true, expectedCredit: billed }, deps());
  assert.equal(result.next.orders.length, 1);
  assert.equal(result.next.orders[0].quote.customsHelp, undefined);
  assert.equal(result.next.orders[0].balanceUsed, billed);
});

test('(f) only unreachable stores give err_38; any other blocked line gives err_36', async () => {
  const old = now - 2 * 60 * 60_000;
  const unreachable = addToCart(blank(), product('f1', 40, { sourceCheckedAt: old }), 'Black · 9', now, tariff);
  const first = await prepareAction(unreachable, { type: 'cart-check' }, deps({ fetchProduct: down }));
  assert.equal(first.refusal, 'err_38');
  assert.equal(first.next.cart[0].sourceIssue.kind, 'unreachable');
  const mixed = addToCart(unreachable, product('f2', 30, { sourceCheckedAt: old }), 'Black · 9', now, tariff);
  const fetchProduct = async (url) => url.endsWith('/f1') ? down() : live(30, { currency: 'EUR' });
  const second = await prepareAction(mixed, checkout(mixed), deps({ fetchProduct }));
  assert.equal(second.refusal, 'err_36');
  assert.deepEqual(second.next.cart.map((item) => item.sourceIssue?.kind), ['unreachable', 'currency']);
  assert.equal(second.next.orders.length, 0);
});

test('(g) cart-add: a changed store price is a 409 err_34; a store failure without the manual right is rethrown', async () => {
  const add = (overrides = {}) => ({ type: 'cart-add', product: product('g', 40, overrides), variant: 'Black · 9' });
  await assert.rejects(prepareAction(blank(), add(), deps({ fetchProduct: async () => live(44) })),
    (error) => error instanceof ActionError && error.status === 409 && error.code === 'err_34');
  await assert.rejects(prepareAction(blank(), add(), deps({ fetchProduct: down })), error=>error instanceof ActionError && error.code==='err_38');
  // A buyer-confirmed product goes on when the store cannot answer (the manual form after a failed import, 30.10.2026).
  const confirmed = await prepareAction(blank(), add({ sourceManuallyConfirmed: true }), deps({ fetchProduct: down }));
  assert.equal(confirmed.refusal, undefined);
  assert.equal(confirmed.next.cart[0].product.sourceManuallyConfirmed, true);
  assert.equal(confirmed.next.cart[0].product.sourceCheckedAt, undefined, 'never marked as checked by the store');
  // A verified add records the check on the same action object the route reads afterwards.
  const action = add({ sourceCheckedAt: 1, stockQuantity: 99 });
  const verified = await prepareAction(blank(), action, deps({ fetchProduct: async () => live(40) }));
  assert.equal(action.product.sourceCheckedAt, now);
  assert.equal(action.product.stockQuantity, undefined);
  assert.equal(verified.verifiedSource.price, 40);
  assert.equal(verified.next.cart[0].product.sourceCheckedAt, now);
});

test('the server charges the fixed rate for catalog and link orders, using only checked goods prices', async () => {
  const knownShipping = async () => live(40, { shipping: 20, shippingCurrency: 'USD' });
  const action = () => ({ type: 'cart-add', product: product('flat', 40, { sourceShipping: 0, sourceShippingUsd: 0 }), variant: 'Black · 9' });
  for (const editorialShipping of [async () => undefined, async () => ({ sourceShippingUsd: 50, sourceShippingEstimated: false })]) {
    const result = await prepareAction(blank(), action(), deps({ fetchProduct: knownShipping, editorialShipping }));
    const [line] = result.next.cart;
    assert.equal(line.quote.sourceShipping, Math.ceil(7.99 * tariff.fx));
    assert.equal(holdOf(result.next.cart), 0);
    const placed = await prepareAction(result.next, checkout(result.next), deps({ fetchProduct: knownShipping, editorialShipping }));
    assert.equal(placed.next.orders[0].quote.sourceShipping, Math.ceil(7.99 * tariff.fx));
    assert.equal(placed.next.orders[0].quote.storeShippingFixed, true);
  }
  await assert.rejects(prepareAction(blank(), action(), deps({ fetchProduct: async () => live(41) })),
    (error) => error instanceof ActionError && error.status === 409 && error.code === 'err_34');
});

test('the catalog record is found by canonical link in published cards and community deals only', () => {
  const document = structuredClone(initialCatalog());
  const card = document.entries.find((entry) => entry.published && !communityCatalogProducts.some((deal) => deal.id === entry.id));
  card.published.sourceShippingUsd = 7;
  card.published.sourceShippingEstimated = false;
  const tracked = new URL(card.published.sourceUrl);
  tracked.searchParams.set('utm_source', 'ad');
  assert.deepEqual(editorialShippingFor(document, tracked.href), { sourceShippingUsd: 7, sourceShippingEstimated: false });
  const deal = communityCatalogProducts[0];
  assert.deepEqual(editorialShippingFor({ ...document, entries: [] }, deal.sourceUrl), { sourceShippingUsd: 10, sourceShippingEstimated: true });
  // A customer's link draft is not published: it grants nothing, and neither do unknown or unsupported links.
  const draftOnly = { ...document, entries: [{ ...card, published: undefined, origin: 'customer-link', queueState: 'queued' }] };
  assert.equal(editorialShippingFor(draftOnly, card.draft.sourceUrl), undefined);
  assert.equal(editorialShippingFor(document, 'https://www.amazon.com/dp/NOT-IN-CATALOG'), undefined);
  assert.equal(editorialShippingFor(document, 'https://example.org/item'), undefined);
  assert.equal(editorialShippingFor(document, undefined), undefined);
});

test('(i) a product the store no longer confirms is a 400 with a localized code', async () => {
  const add = (overrides = {}) => ({ type: 'cart-add', product: product('i', 40, overrides), variant: 'Black · 9' });
  const code = (expected) => (error) => error instanceof ActionError && error.status === 400 && error.code === expected;
  await assert.rejects(prepareAction(blank(), add({ sourcePrice: undefined }), deps({ fetchProduct: async () => live(40) })), code('err_67'));
  await assert.rejects(prepareAction(blank(), add(), deps({ fetchProduct: async () => live(40, { currency: 'EUR' }) })), code('err_68'));
  await assert.rejects(prepareAction(blank(), add(), deps({ fetchProduct: async () => live(40, { variants: [{ id: 'v10', label: 'Black · 10', price: 40 }] }) })), code('err_69'));
  await assert.rejects(prepareAction(blank(), add(), deps({ fetchProduct: async () => live(undefined, { variants: [{ id: 'v9', label: 'Black · 9', available: true }] }) })), code('err_70'));
  await assert.rejects(prepareAction(blank(), add(), deps({ fetchProduct: async () => live(40, { variants: [{ id: 'v9', label: 'Black · 9', price: 40, quantity: 0 }] }) })), code('err_71'));
});

test('the route maps coded errors and detects a stale revision', async () => {
  assert.deepEqual(codedActionError(new ActionError(409, 'err_34')), { status: 409, code: 'err_34' });
  // Zod's raw JSON never reaches the customer: a recipient field gets err_80, anything else the generic err_10.
  const recipientIssue = deliveryProfileSchema.safeParse({ recipient: 'A', phone: '+998901234567', region: 'Ташкент', city: 'Ташкент', address: 'ул.' }).error;
  assert.deepEqual(codedActionError(recipientIssue), { status: 400, code: 'err_80' });
  assert.deepEqual(codedActionError(z.object({ count: z.number() }).safeParse({ count: 'x' }).error), { status: 400, code: 'err_10' });
  assert.deepEqual(codedActionError(Object.assign(Error('Укажите почтовый индекс получателя: 6 цифр.'), { code: 'err_61' })), { status: 400, code: 'err_61' });
  assert.equal(codedActionError(Object.assign(Error('socket'), { code: 'ECONNRESET' })), undefined);
  assert.equal(codedActionError(Error('Корзина пуста.')), undefined);
  assert.equal(codedActionError(new UnsupportedStoreError()), undefined, 'a code whose text needs the store count keeps its message');
  assert.equal(codedActionError('err_1'), undefined);
  // A domain check that throws a coded Error reaches the route as that code.
  const cart = addToCart(blank(), product('j', 40, { sourceCheckedAt: now }), 'Black · 9', now, tariff);
  await assert.rejects(prepareAction(cart, { ...checkout(cart), delivery: { ...home, postalCode: '' } }, deps()),
    (error) => assert.deepEqual(codedActionError(error), { status: 400, code: 'err_61' }) ?? true);
  assert.equal(staleRevision(4, 4), false);
  assert.equal(staleRevision(3, 4), true);
  assert.equal(staleRevision(undefined, 0), true);
});

test('a higher stated delivery and a changed delivery currency cannot charge customers more than the flat rate', async () => {
  const state = addToCart(blank(), product('above', 100, { sourceShipping: 80, sourceShippingUsd: 80, sourceShippingEstimated: false }), 'Black · 9', now, tariff);
  const checked = await prepareAction(state, { type: 'cart-check' }, deps({ fetchProduct: async () => live(100, { shipping: 93, shippingCurrency: 'EUR' }) }));
  assert.equal(checked.refusal, undefined);
  assert.equal(checked.next.cart[0].quote.sourceShipping, 0);
  assert.equal(holdOf(checked.next.cart), 0);
});

test('(h5) without a store response a claimed known delivery is the reserve at cart-add', async () => {
  const crafted = { sourceUrl:'https://merchant-example.com/product/m1', sourceShipping: 0, sourceShippingUsd: 0, sourceShippingEstimated: false, sourceManuallyConfirmed: true };
  const blocked = async () => { throw new ManualEntryFallbackError('blocked'); };
  const added = await prepareAction(blank(), { type: 'cart-add', product: product('m1', 5, crafted), variant: 'Black · 9' }, deps({ fetchProduct: blocked }));
  const [line] = added.next.cart;
  assert.deepEqual([line.product.sourceShippingEstimated, line.product.sourceShippingUsd], [true, 10]);
  assert.equal(line.quote.sourceShipping, Math.ceil(7.99 * tariff.fx));
  assert.equal(holdOf(added.next.cart), 0);
});
