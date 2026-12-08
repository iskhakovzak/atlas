import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';

// Audit 8.12.2026: a recent wall was answered (and told to the owner) before the import rate limit was charged, so
// repeating one failing link flooded the owner's Telegram for free. Telegram and the store are stubbed.
test('repeating a failing link is charged like a live import and tells the owner once', async t => {
  const h = routeHarness({ATLAS_IMPORT_MONITOR: 'on', ATLAS_MONITOR_TELEGRAM: '112200', TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_BOT_USERNAME: 'atlas_test_bot'});
  t.after(() => h.db.sqlite.close());
  const {POST} = await h.route('app/api/import/route.ts');
  const url = 'https://www.hoka.com/products/replay-limit-fixture';
  const alerts = [];
  let storeCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    if (new URL(String(input)).hostname === 'api.telegram.org') {
      alerts.push(JSON.parse(init.body).text);
      return Response.json({ok: true, result: {message_id: alerts.length}});
    }
    assert.equal(String(input), url);
    storeCalls++;
    return new Response('Access denied', {status: 403});
  });
  const statuses = [];
  for (let i = 0; i < 9; i++) {
    const response = await h.call(POST, {method: 'POST', url: '/api/import', body: {url}});
    statuses.push(response.status);
    await h.settle();
  }
  assert.equal(storeCalls, 1, 'the store is asked once; the rest are the remembered wall');
  // A guest's own bucket holds 6 a minute (lib/market/import-preview.ts): the live attempt and 5 repeats, then 429.
  assert.deepEqual(statuses, [422, 422, 422, 422, 422, 422, 429, 429, 429]);
  assert.equal(alerts.filter(text => /^⚠️ Импорт не удался/.test(text)).length, 1, 'one message for one guest wall');
  assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_import_outcomes').get().n, 1, 'repeats are not new attempts');
});

test('a stored import still answers without spending the limit', async t => {
  const h = routeHarness({});
  t.after(() => h.db.sqlite.close());
  const {POST} = await h.route('app/api/import/route.ts');
  const url = 'https://www.hoka.com/products/cached-limit-fixture';
  const now = Date.now();
  h.db.sqlite.prepare('INSERT INTO market_import_cache (url,payload,expires_at,updated_at) VALUES (?,?,?,?)')
    .run(url, JSON.stringify({sourceUrl: url, title: 'Cached fixture', brand: 'HOKA', price: 42, currency: 'USD', images: [], variants: [], warnings: []}), now + 600_000, now - 1000);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('a stored import asks no store'); });
  for (let i = 0; i < 10; i++) {
    const response = await h.call(POST, {method: 'POST', url: '/api/import', body: {url}});
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).cached, true);
  }
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_rate_limits WHERE key LIKE 'guest:import:%'").get().n, 0);
});
