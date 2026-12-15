import test from 'node:test';
import assert from 'node:assert/strict';
import { scanLines, totals, lineCents } from '../lib/market/scan-draft.ts';
import { routeHarness } from './support/route-harness.mjs';
test('the draft sums unit prices, separates currencies and excludes receipt totals', () => {
  const items = scanLines('Running shoes 9.5 US ×2 $89.00\nGloves\n12,90 EUR\nShipping $5.00\nTotal $183.00');
  assert.equal(items.length, 2);
  assert.equal(items[0].name, 'Running shoes 9.5 US');
  assert.equal(totals(items), 'USD 178.00 · EUR 12.90');
  assert.equal(lineCents({ ...items[0], qty: '0' }), 0);
  assert.equal(scanLines('no price').length, 0);
});
test('MCP draft tool never needs an account. Invalid origin, invalid tool and order writes fail', async () => {
  const h = routeHarness();
  const { POST } = await h.route('app/api/mcp/route.ts');
  const call = (method, params = {}, origin = 'https://atlasmarket.uz') =>
    h.call(POST, { origin, method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params } });
  assert.equal(
    (await (await call('initialize', { protocolVersion: '2025-06-18' })).json()).result.protocolVersion,
    '2025-06-18',
  );
  const tool = (await (await call('tools/list')).json()).result.tools[0];
  assert.equal(tool.annotations.readOnlyHint, true);
  const result = (await (await call('tools/call', { name: tool.name, arguments: { text: 'Shirt $10' } })).json())
    .result;
  assert.match(result.content[0].text, /USD 10.00/);
  assert.equal((await call('ping', {}, 'https://other.example')).status, 403);
  assert.equal((await (await call('tools/call', { name: 'order.cancel' })).json()).error.code, -32602);
  h.db.sqlite.close();
});

test('draft recognises stacked quantities, does not add discounts or fragment large prices', () => {
  const items = scanLines(
    'Bag\nQty: 3\n$7.25\nHat ×2 @ £4.50\nPromo -$4.00\nCoupon -$6\nLarge 1,450.00 USD\nSubtotal $14',
  );
  assert.deepEqual(
    items.map((row) => row.name),
    ['Bag', 'Hat'],
  );
  assert.equal(totals(items), 'USD 21.75 · GBP 9.00');
  assert.equal(scanLines('Socks $1\n'.repeat(35)).length, 30);
});
