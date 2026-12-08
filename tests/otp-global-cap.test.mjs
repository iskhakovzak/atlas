import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryD1, routeHarness} from './support/route-harness.mjs';
import {limitName, recordAbuse, watchedLimit} from '../lib/auth/abuse-alert.ts';

// Audit 8.12.2026: only per-address (10 a day) and per-network (20 an hour) limits stood between many addresses
// from many networks and the SMS/e-mail bill. A ceiling per channel for everyone together now applies, set by
// ATLAS_*_CODES_PER_HOUR / _PER_DAY. Resend, Eskiz and Telegram are stubbed: nothing leaves the machine.

test('the global ceilings keep their channel and window in the log and alert even after another alert this hour', async () => {
  assert.equal(limitName('send-global:phone:hour'), 'send-global:phone:hour');
  assert.equal(limitName('send-global:email:day'), 'send-global:email:day');
  for (const name of ['send-global:phone:hour', 'send-global:phone:day', 'send-global:email:hour', 'send-global:email:day']) assert.ok(watchedLimit(name), name);
  const db = memoryD1(), sent = [];
  const deps = {db, now: Math.floor(Date.now() / 3_600_000) * 3_600_000 + 5, send: async html => { sent.push(html); }};
  assert.deepEqual(await recordAbuse(deps, {kind: 'rate_limit', limit: 'send-ip'}), {alerted: true});
  assert.deepEqual(await recordAbuse(deps, {kind: 'rate_limit', limit: 'send-global:phone:hour'}), {alerted: true}, 'not hidden by the send-ip alert');
  assert.deepEqual(await recordAbuse(deps, {kind: 'rate_limit', limit: 'send-global:phone:hour'}), {alerted: false}, 'once an hour per ceiling');
  assert.match(sent[1], /общий потолок SMS-кодов за час/);
});

test('past the hourly and daily ceiling every address is refused, the owner hears once per window, other channels go on', async t => {
  const h = routeHarness({
    RESEND_API_KEY: 'test-resend-key', ATLAS_AUTH_EMAIL_FROM: 'Atlas <login@atlas.test>', ATLAS_AUTH_DEV_CODES: 'false',
    ATLAS_EMAIL_CODES_PER_HOUR: '3', ATLAS_EMAIL_CODES_PER_DAY: '5',
    ATLAS_IMPORT_MONITOR: 'on', ATLAS_MONITOR_TELEGRAM: '777000', TELEGRAM_BOT_TOKEN: '123:test', TELEGRAM_BOT_USERNAME: 'atlas_test_bot',
  });
  t.after(() => h.db.sqlite.close());
  const emails = [], alerts = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const host = new URL(String(url)).hostname;
    if (host === 'api.resend.com') { emails.push(JSON.parse(init.body).to[0]); return Response.json({id: 'email-' + emails.length}); }
    assert.equal(host, 'api.telegram.org');
    alerts.push(JSON.parse(init.body).text);
    return Response.json({ok: true, result: {message_id: alerts.length}});
  });
  let clock = Math.floor(Date.now() / 86_400_000) * 86_400_000 + 60_000;
  t.mock.method(Date, 'now', () => clock);
  const {POST} = await h.route('app/api/auth/otp/route.ts');
  let n = 0;
  const start = (channel = 'email') => {
    n++;
    const target = channel === 'email' ? `person${n}@example.uz` : '+99890123' + String(4000 + n);
    return h.call(POST, {method: 'POST', url: '/api/auth/otp', body: {step: 'start', channel, target}, headers: {'cf-connecting-ip': `198.51.100.${n}`}});
  };
  for (let i = 0; i < 3; i++) assert.equal((await start()).status, 200);
  const refused = await start();
  assert.equal(refused.status, 429);
  assert.deepEqual(await refused.json(), {error: 'too_many_requests'});
  assert.equal((await start()).status, 429);
  await h.settle();
  assert.equal(emails.length, 3, 'nothing past the ceiling reaches the provider');
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /общий потолок кодов на почту за час/);
  assert.doesNotMatch(alerts[0], /example\.uz|198\.51\.100/);
  // SMS without a provider here (and the dev codes off): the e-mail ceiling does not touch it.
  assert.equal((await start('phone')).status, 503);
  // The next hour: two more fit in the day, then the daily ceiling, told once.
  clock += 3_600_000;
  for (let i = 0; i < 2; i++) assert.equal((await start()).status, 200);
  assert.equal((await start()).status, 429);
  await h.settle();
  assert.equal(emails.length, 5);
  assert.equal(alerts.length, 2);
  assert.match(alerts[1], /общий потолок кодов на почту за сутки/);
});
