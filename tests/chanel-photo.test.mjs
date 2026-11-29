import test from 'node:test';
import assert from 'node:assert/strict';
import { routeHarness } from './support/route-harness.mjs';
import { sizedImage } from '../lib/market/image-size.ts';

const path = '/images//t_one/q_auto:good,f_auto,w_620/fixture-powder-132210.jpg';
const source = 'https://www.chanel.com' + path;
const url = '/api/chanel-photo?path=' + encodeURIComponent(path);

test('Chanel display uses a bounded same-origin photo route', async t => {
  assert.equal(sizedImage(source, 960), url);
  assert.equal(sizedImage(source.replace('www.chanel.com', 'www.chanel.com.invalid'), 960), source.replace('www.chanel.com', 'www.chanel.com.invalid'));
  const harness = routeHarness();
  t.after(() => harness.db.sqlite.close());
  const {GET} = await harness.route('app/api/chanel-photo/route.ts');
  const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0);
  let html = false;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    calls++;
    assert.equal(target, source);
    assert.equal(init.redirect, 'error');
    return new Response(html ? '<html>Access denied</html>' : png);
  });
  for (const value of ['https://other.example/a.jpg', '/images/t_one/../a.jpg', '/images/t_one/q_auto/%2e%2e.jpg']) {
    const r = await GET(new Request('https://atlasmarket.uz/api/chanel-photo?path=' + encodeURIComponent(value)));
    assert.equal(r.status, 400);
  }
  assert.equal(calls, 0);
  const req = new Request('https://atlasmarket.uz' + url);
  const ok = await GET(req);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await ok.arrayBuffer()), png);
  html = true;
  assert.equal((await GET(req)).status, 502);
});
