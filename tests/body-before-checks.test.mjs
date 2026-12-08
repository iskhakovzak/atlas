import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness, origin} from './support/route-harness.mjs';

// Audit 8.12.2026: large bodies were read before the cheap checks. POST /api/passport read up to 10 MB before
// answering 410; POST /api/import/device parsed up to 4 MB before its rate limit.

/** A request whose body records whether anyone read it. */
function watched(path, {headers = {}, from = origin, size = 64} = {}) {
  const state = {read: false};
  const body = new ReadableStream({
    pull(controller) {
      state.read = true;
      controller.enqueue(new TextEncoder().encode(JSON.stringify({url: 'https://www.sephora.com/product/x-P1', html: 'x'.repeat(size)})));
      controller.close();
    },
  }, {highWaterMark: 0});
  const request = new Request(new URL(path, origin), {method: 'POST', body, duplex: 'half',
    headers: {'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', ...(from ? {origin: from} : {}), ...headers}});
  return {request, state};
}

test('a passport upload is refused with 410 before the body, the session or the Origin', async t => {
  const h = routeHarness({});
  t.after(() => h.db.sqlite.close());
  const {POST} = await h.route('app/api/passport/route.ts');
  for (const from of [origin, 'https://evil.example', null]) {
    const {request, state} = watched('/api/passport', {from, headers: {'content-length': '10000000'}});
    const response = await POST(request);
    assert.equal(response.status, 410);
    assert.equal((await response.json()).errorCode, 'err_79');
    assert.equal(response.headers.get('connection'), 'close');
    assert.equal(state.read, false, 'not a byte of the upload is read');
  }
});

test('a device page: Origin, declared size and the rate limit come before the body is read', async t => {
  const h = routeHarness({});
  t.after(() => h.db.sqlite.close());
  const {POST} = await h.route('app/api/import/device/route.ts');
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('the device route never contacts the store'); });
  const foreign = watched('/api/import/device', {from: 'https://evil.example'});
  assert.equal((await POST(foreign.request)).status, 403);
  assert.equal(foreign.state.read, false);
  const huge = watched('/api/import/device', {headers: {'content-length': '4000001'}});
  assert.equal((await POST(huge.request)).status, 413);
  assert.equal(huge.state.read, false);
  // A guest's bucket holds 6 a minute: the seventh is refused without reading its page.
  for (let i = 0; i < 6; i++) {
    const allowed = watched('/api/import/device');
    assert.equal((await POST(allowed.request)).status, 422);
    assert.equal(allowed.state.read, true);
  }
  const flood = watched('/api/import/device');
  assert.equal((await POST(flood.request)).status, 429);
  assert.equal(flood.state.read, false);
  // A body larger than it said is still cut off while reading.
  const lying = watched('/api/import/device', {headers: {'cf-connecting-ip': '203.0.113.10'}, size: 4_100_000});
  assert.equal((await POST(lying.request)).status, 413);
});
