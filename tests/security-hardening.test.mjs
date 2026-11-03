import test from 'node:test';
import assert from 'node:assert/strict';
import { products, blank, addToCart, cartSignature, checkoutCart } from '../lib/market/domain.ts';
import { actionSchema } from '../lib/market/actions.ts';
import { customsVersion } from '../lib/market/world.ts';
import nextConfig from '../next.config.ts';

test('no customer action replaces the whole account document', () => {
  const forged = { ...blank(), entries: [{ id: 'x', orderId: 'AT-X', at: 1, amount: 50_000_000, debit: 'atlas-cash', credit: 'customer-credit', description: 'forged' }] };
  assert.equal(actionSchema.safeParse({ type: 'import-legacy', data: JSON.stringify(forged) }).success, false);
});

test('new order numbers carry 48 random bits', () => {
  let s = addToCart(blank(), products[0], 'US 9', 1000);
  s = checkoutCart(s, 'purchase-1', cartSignature(s.cart), false, 1001, customsVersion);
  assert.match(s.orders[0].id, /^AT-[0-9A-F]{12}$/);
});

test('every page refuses to be framed while the CSP only reports', async () => {
  const rules = await nextConfig.headers();
  const security = rules.filter((rule) => rule.source === '/' || rule.source === '/:path*');
  assert.equal(security.length, 2);
  for (const rule of security) {
    const headers = new Map(rule.headers.map(({ key, value }) => [key, value]));
    assert.equal(headers.get('X-Frame-Options'), 'DENY', rule.source);
  }
  // The other rules only give public/ files back their hour of browser caching (vinext 1.4, 3 November 2026);
  // "/:path*" above still covers those paths, and the service worker keeps the revalidating default.
  for (const rule of rules.filter((rule) => !security.includes(rule))) {
    assert.deepEqual(rule.headers, [{ key: 'Cache-Control', value: 'public, max-age=3600' }], rule.source);
    assert.notEqual(rule.source, '/push-sw.js');
  }
});
