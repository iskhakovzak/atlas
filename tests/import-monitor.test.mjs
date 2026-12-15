import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {
  classifyImportError, customerLines, digestMessage, eventMessage, gatewayAlive, probeGateway, recordGatewayProbe, recordImport,
  sendDailyDigest, staleMarkMs, storeOfHost, tashkentDayStart,
} from '../lib/market/import-monitor.ts';

// Import monitor (owner, 30.10.2026): no request reaches Telegram here; messages are collected from `send`.

function harness(now = Date.UTC(2026, 9, 30, 9, 0)) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('CREATE TABLE market_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL);');
  sqlite.exec('CREATE TABLE market_rate_limits(key TEXT PRIMARY KEY NOT NULL,count INTEGER NOT NULL,expires_at INTEGER NOT NULL);');
  sqlite.exec(readFileSync(new URL('../drizzle/0016_import_outcomes.sql', import.meta.url), 'utf8').replaceAll('--> statement-breakpoint', ''));
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({results: sqlite.prepare(sql).all(...args)}),
    run: async () => sqlite.prepare(sql).run(...args),
  });
  const sent = [];
  const state = {now};
  const deps = () => ({db: {prepare: sql => statement(sql)}, send: async html => { sent.push(html); }, now: state.now});
  return {sqlite, sent, state, deps, rows: () => sqlite.prepare('SELECT host,kind,reason,user_id FROM market_import_outcomes ORDER BY created_at').all()};
}

const customer = {userId: 'phone:+998901234567', name: 'Азиз', phone: '+998901234567', email: 'aziz@example.com', telegramId: '777'};
const blocked = Object.assign(new Error('x'), {name: 'ManualEntryFallbackError', reason: 'blocked'});

test('errors are sorted into failures, link problems and non-failures, in plain words', () => {
  const failed = classifyImportError(blocked, 'HTTP 403 · защита akamai');
  assert.equal(failed.kind, 'failed');
  assert.equal(failed.reason, 'blocked');
  assert.match(failed.detail, /^Магазин заблокировал загрузку .*\(HTTP 403 · защита akamai\)\.$/);
  assert.equal(classifyImportError(Object.assign(new Error(''), {name: 'ManualEntryFallbackError', reason: 'pending'})), undefined, 'Walmart still collecting');
  assert.equal(classifyImportError(Object.assign(new Error(''), {name: 'ManualEntryFallbackError', reason: 'manual'})), undefined, 'a store Atlas never reads');
  assert.equal(classifyImportError(new Error('Магазин сообщил, что карточка товара не найдена. Проверьте ссылку.')).kind, 'link');
  assert.equal(classifyImportError(Object.assign(new Error('aborted'), {name: 'AbortError'})).reason, 'timeout');
  assert.deepEqual(classifyImportError(new Error('Не удалось загрузить товар.')), {kind: 'failed', reason: 'error', detail: 'Не удалось загрузить товар.'});
});

test('the customer block gives every way to call back; a guest is named as one; HTML is escaped', () => {
  const lines = customerLines(customer);
  assert.match(lines, /Покупатель: Азиз/);
  assert.match(lines, /📞 \+998901234567/);
  assert.match(lines, /✉️ aziz@example\.com/);
  assert.match(lines, /<a href="tg:\/\/user\?id=777">/);
  assert.match(lines, /https:\/\/atlasmarket\.uz\/admin\?tab=customers&amp;customer=phone%3A%2B998901234567/);
  assert.match(customerLines({...customer,telegramUsername:'verified_buyer'}), /https:\/\/t\.me\/verified_buyer/);
  assert.equal(customerLines(undefined), 'Покупатель: не вошёл в аккаунт');
  assert.match(customerLines({userId: 'tg:1', name: 'A'}), /Контакта нет/);
  const message = eventMessage({host: 'www.nike.com', url: 'https://nike.com/p?a=1&b=<x>', kind: 'failed', detail: 'Магазин <b>', customer});
  assert.match(message, /⚠️ Импорт не удался — <b>nike\.com<\/b>/);
  assert.match(message, /a=1&amp;b=&lt;x&gt;/);
  assert.match(message, /Что случилось: Магазин &lt;b&gt;/);
  assert.match(message, /Покупателю открылась ручная форма/);
});

test('a failure is told with the customer once per store and reason in 30 minutes; 2 in a row mark the store down once; a success brings it back', async () => {
  const h = harness();
  const fail = {host: 'www.zara.com', url: 'https://www.zara.com/p1', kind: 'failed', reason: 'blocked', detail: 'Магазин заблокировал загрузку.', customer};
  await recordImport(h.deps(), fail);
  assert.equal(h.sent.length, 1, 'one failure: the customer message, no alarm yet');
  h.state.now += 60_000;
  await recordImport(h.deps(), fail);
  assert.equal(h.sent.length, 2, 'the same customer again within 30 minutes: counted, not told again');
  assert.match(h.sent[1], /^🔴 <b>zara\.com<\/b> не импортируется: 2 неудачи подряд/);
  h.state.now += 60_000;
  await recordImport(h.deps(), {...fail, customer: {...customer, userId: 'email:other@example.com', name: 'Другой'}});
  assert.equal(h.sent.length, 3, 'another customer is told: the owner can call each one back');
  assert.match(h.sent[2], /Покупатель: Другой/);
  assert.equal(h.sent.filter(m => m.startsWith('🔴')).length, 1, 'still down: the alarm is not repeated');
  h.state.now += 40 * 60_000;
  await recordImport(h.deps(), {host: 'www.zara.com', url: 'https://www.zara.com/p2', kind: 'ok'});
  assert.match(h.sent[3], /^🟢 <b>zara\.com<\/b> снова импортируется\. Не работал 41 мин\.$/);
  await recordImport(h.deps(), {host: 'www.zara.com', url: 'https://www.zara.com/p2', kind: 'ok'});
  assert.equal(h.sent.length, 4, 'a success while up says nothing');
  assert.deepEqual(h.rows().map(row => row.kind), ['failed', 'failed', 'failed', 'ok', 'ok']);
  assert.equal(h.rows()[0].user_id, customer.userId, 'the account id is kept, never the contact');
});

test('a success between two failures resets the count; a link problem never raises the alarm', async () => {
  const h = harness();
  const fail = {host: 'nike.com', url: 'https://nike.com/a', kind: 'failed', detail: 'x', customer};
  await recordImport(h.deps(), fail);
  h.state.now += 1000;
  await recordImport(h.deps(), {host: 'nike.com', url: 'https://nike.com/b', kind: 'ok'});
  h.state.now += 1000;
  await recordImport(h.deps(), fail);
  h.state.now += 1000;
  await recordImport(h.deps(), {host: 'nike.com', url: 'https://nike.com/c', kind: 'link', detail: 'Магазин убрал карточку товара.', customer});
  h.state.now += 1000;
  await recordImport(h.deps(), {host: 'nike.com', url: 'https://nike.com/c', kind: 'link', detail: 'Магазин убрал карточку товара.', customer});
  assert.equal(h.sent.filter(m => m.startsWith('🔴')).length, 0);
  assert.match(h.sent.at(-1), /^ℹ️ Ссылка не на товар — <b>nike\.com<\/b>/);
});

test('a store Atlas does not read is told with who asked; the first of the day is marked new', async () => {
  const h = harness();
  const ask = {host: 'www.shein.com', url: 'https://www.shein.com/x', kind: 'unsupported', customer};
  await recordImport(h.deps(), ask);
  await recordImport(h.deps(), ask);
  assert.equal(h.sent.length, 1, 'the same customer and store: once a day');
  await recordImport(h.deps(), {...ask, customer: {...customer, userId: 'tg:5', name: 'Второй'}});
  assert.match(h.sent[0], /^🆕 Хотели магазин, которого у нас нет: <b>shein\.com<\/b> \(сегодня впервые\)/);
  assert.match(h.sent[0], /Можно предложить выкуп вручную/);
  assert.match(h.sent[1], /^🛍 Хотели магазин/);
  assert.doesNotMatch(h.sent[1], /впервые/);
  assert.equal(h.rows().length, 3, 'every ask is counted for the summary');
});

test('quiet attempts count without a customer message; a replayed failure is told but not counted', async () => {
  const h = harness();
  const fail = {host: 'gap.com', url: 'https://gap.com/a', kind: 'failed', detail: 'x'};
  await recordImport(h.deps(), {...fail, quiet: true});
  assert.equal(h.sent.length, 0);
  await recordImport(h.deps(), {...fail, replay: true, customer});
  assert.equal(h.sent.length, 1, 'the customer who got the same failure again is told about');
  assert.equal(h.rows().length, 1, 'no new attempt, no new row');
  assert.equal(h.sent.filter(m => m.startsWith('🔴')).length, 0, 'one real failure is not two');
});

test('flood: guests are told once per store and reason in 30 minutes, then with the count; replays and made-up stores are thinned; an hourly cap', async () => {
  const h = harness();
  const guest = {host: 'www.nike.com', url: 'https://www.nike.com/t/x', kind: 'failed', reason: 'blocked', detail: 'x'};
  for (let i = 0; i < 6; i++) { await recordImport(h.deps(), guest); h.state.now += 1000; }
  assert.equal(h.sent.filter(m => m.startsWith('⚠️')).length, 1, 'six guests, one message');
  assert.match(h.sent[0], /Покупатель: не вошёл в аккаунт/);
  h.state.now += 30 * 60_000;
  await recordImport(h.deps(), guest);
  assert.match(h.sent.at(-1), /^⚠️ Импорт не удался[\s\S]*\nЕщё 5 таких же попыток гостей за прошлые 30 минут — без отдельных сообщений\.$/);
  assert.equal(h.rows().filter(row => row.kind === 'failed').length, 7, 'every attempt is still counted');
  // The same wall answered again and again (the route's replay) tells the owner once.
  const before = h.sent.length;
  for (let i = 0; i < 20; i++) await recordImport(h.deps(), {...guest, host: 'www.gap.com', url: 'https://www.gap.com/p', replay: true, customer});
  assert.equal(h.sent.length - before, 1);
  // Links to made-up stores: the first of the day for each store, and never more than the hourly cap.
  const flood = harness();
  for (let i = 0; i < 50; i++) await recordImport(flood.deps(), {host: `shop${i}.example`, url: `https://shop${i}.example/p`, kind: 'unsupported'});
  assert.equal(flood.sent.length, 31);
  assert.match(flood.sent.at(-1), /^🔇 Сообщений об импорте за час больше 30/);
  assert.equal(flood.rows().length, 50, 'the summary still sees all of them');
  for (let i = 0; i < 3; i++) await recordImport(flood.deps(), {host: 'shop0.example', url: 'https://shop0.example/p', kind: 'unsupported'});
  assert.equal(flood.sent.length, 31, 'a store asked again the same day says nothing more');
  flood.state.now += 60 * 60_000;
  await recordImport(flood.deps(), {host: 'shop99.example', url: 'https://shop99.example/p', kind: 'unsupported'});
  assert.equal(flood.sent.length, 32, 'the next hour speaks again');
  // A customer's account id never lands in the limit keys.
  assert.equal(h.sqlite.prepare("SELECT COUNT(*) AS n FROM market_rate_limits WHERE key LIKE '%phone:%' OR key LIKE '%998901234567%'").get().n, 0);
});

test('only the gateway response is healthy, retry a lost probe without a false outage', async () => {
  const h = harness();
  const endpoint = 'https://gateway.example.com/v1/fetch';
  const calls = [];
  const request = async (url, init) => {
    calls.push({url, method: init.method, redirect: init.redirect, body: init.body});
    if (calls.length === 1) throw new TypeError('fetch failed');
    return new Response('', {status: 415});
  };
  for (const status of [0, 200, 301, 403, 404, 502, 530]) assert.equal(gatewayAlive({configured: true, status}), false);
  assert.equal(await recordGatewayProbe(h.deps(), await probeGateway('', request)), 'not-configured');
  const probe = await probeGateway(endpoint, request);
  assert.equal(probe.attempts, 2);
  assert.equal(await recordGatewayProbe(h.deps(), probe), 'up');
  assert.equal((await probeGateway(endpoint, request)).attempts, 1);
  assert.deepEqual(calls, Array(3).fill({url:endpoint, method:'POST', redirect:'manual', body:undefined}));
  assert.equal(h.sent.length, 0);
});

test('two failed requests raise one alert. Success, failure and success do not flap it', async () => {
  const h = harness();
  const bad = await probeGateway('https://gateway.example.com/v1/fetch', async () => new Response('', {status:502}));
  assert.equal(bad.attempts,2);
  const ok = {configured:true, status:415, ms:650};
  const run = (probe, minutes = 10) => {
    h.state.now += minutes * 60_000;
    return recordGatewayProbe(h.deps(),probe);
  };
  assert.equal(await run(bad),'down');
  assert.match(h.sent[0], /^🔴 Шлюз импорта недоступен \(HTTP 502\)/);
  assert.equal(await run(ok),'recovering');
  assert.equal(await run(ok,0),'recovering','duplicate timer call');
  assert.equal(await run(bad),'down');
  assert.equal(await run(ok),'recovering');
  assert.equal(await run(ok,20),'recovering','missed timer');
  assert.equal(h.sent.length,1);
  await sendDailyDigest(h.deps());
  assert.match(h.sent[1], /Ждём повторную проверку/);
  assert.doesNotMatch(h.sent[1], /Сейчас всё работает|не работает: шлюз/);
  assert.equal(await run(ok),'up');
  assert.equal(await run(ok),'up');
  assert.match(h.sent[2], /^🟢 Шлюз импорта снова отвечает.*1 ч\./);
  assert.equal(h.sent.length,3);
  assert.equal(await run(bad),'down');
  assert.equal(h.sent.length,4);
});

test('the summary goes out once a day after 10:00 Tashkent, about yesterday', async () => {
  const before = Date.UTC(2026, 9, 30, 4, 50); // 09:50 in Tashkent
  const h = harness(before);
  const yesterday = tashkentDayStart(before) - 3 * 60 * 60_000;
  const add = (host, kind, at) => h.sqlite.prepare('INSERT INTO market_import_outcomes (id,host,kind,url,created_at) VALUES (?,?,?,?,?)').run(crypto.randomUUID(), host, kind, 'https://x', at);
  add('www.shein.com', 'unsupported', yesterday); add('www.shein.com', 'unsupported', yesterday); add('temu.com', 'unsupported', yesterday);
  add('nike.com', 'ok', yesterday); add('zara.com', 'failed', yesterday);
  add('nike.com', 'ok', tashkentDayStart(before) - 2 * 24 * 60 * 60_000);
  assert.equal(await sendDailyDigest(h.deps()), 'early');
  h.state.now = Date.UTC(2026, 9, 30, 5, 5); // 10:05
  assert.equal(await sendDailyDigest(h.deps()), 'sent-now');
  assert.equal(await sendDailyDigest(h.deps()), 'sent');
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /^📊 Импорт за 2026-10-29/);
  assert.match(h.sent[0], /Загружено: 1 · не удалось: 1 · не та ссылка: 0/);
  assert.match(h.sent[0], /Хотели магазины, которых нет: shein\.com ×2, temu\.com ×1/);
  assert.match(h.sent[0], /Сейчас всё работает\./);
  assert.match(digestMessage('d', [], [{host: 'gateway', since: 0}], 90 * 60_000), /Сейчас не работает: шлюз \(1 ч 30 мин\)/);
});

test('a success on another host of the store clears its mark (Oh Polly: www failed, us worked)', async () => {
  assert.equal(storeOfHost('us.ohpolly.com'), storeOfHost('www.ohpolly.com'));
  assert.equal(storeOfHost('de.tommy.com'), 'tommy.com');
  assert.notEqual(storeOfHost('www.zara.com'), storeOfHost('www.mango.com'));
  const h = harness();
  const fail = {host: 'www.ohpolly.com', url: 'https://www.ohpolly.com/products/a', kind: 'failed', reason: 'blocked', detail: 'x', quiet: true};
  await recordImport(h.deps(), fail); h.state.now += 1000; await recordImport(h.deps(), fail);
  await recordImport(h.deps(), {host: 'www.zara.com', url: 'https://www.zara.com/p', kind: 'failed', reason: 'timeout', detail: 'x', quiet: true});
  await recordImport(h.deps(), {host: 'www.zara.com', url: 'https://www.zara.com/p', kind: 'failed', reason: 'timeout', detail: 'x', quiet: true});
  assert.equal(h.sent.filter(m => m.startsWith('🔴')).length, 2);
  h.state.now += 60_000;
  await recordImport(h.deps(), {host: 'us.ohpolly.com', url: 'https://us.ohpolly.com/products/a', kind: 'ok'});
  assert.match(h.sent.at(-1), /^🟢 <b>us\.ohpolly\.com<\/b> снова импортируется/);
  const marks = h.sqlite.prepare("SELECT key FROM market_settings WHERE key LIKE 'import-monitor:down:%'").all().map(row => row.key);
  assert.deepEqual(marks, ['import-monitor:down:www.zara.com'], 'Zara stays marked: another store');
});

test('the summary lifts a down mark nobody tested for a week and says so once (Zara, 31.10–10.12.2026)', async () => {
  const h = harness(Date.UTC(2026, 11, 10, 5, 5)); // 10:05 in Tashkent
  const old = Date.UTC(2026, 9, 31, 2, 39);
  h.sqlite.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)').run('import-monitor:down:www.zara.com', String(old), old, 'import-monitor');
  h.sqlite.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)').run('import-monitor:down:www.mediamarkt.de', String(h.state.now - 2 * 86_400_000), 0, 'import-monitor');
  h.sqlite.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)').run('import-monitor:down:gateway', String(old), old, 'import-monitor');
  h.sqlite.prepare('INSERT INTO market_import_outcomes (id,host,kind,url,created_at) VALUES (?,?,?,?,?)').run('z', 'www.zara.com', 'failed', 'https://www.zara.com/p', old);
  assert.equal(await sendDailyDigest(h.deps()), 'sent-now');
  assert.match(h.sent[0], /Сейчас не работает: шлюз \([^)]*\), mediamarkt\.de|Сейчас не работает: mediamarkt\.de \([^)]*\), шлюз/);
  assert.match(h.sent[0], /Сняты старые отметки «не работает» \(неделю никто не пробовал, статус неизвестен\): zara\.com/);
  const marks = h.sqlite.prepare("SELECT key FROM market_settings WHERE key LIKE 'import-monitor:down:%' ORDER BY key").all().map(row => row.key);
  assert.deepEqual(marks, ['import-monitor:down:gateway', 'import-monitor:down:www.mediamarkt.de'], 'the gateway mark is the probe’s; a fresh store mark stays');
  assert.ok(staleMarkMs >= 7 * 86_400_000);
});

// The 10-minute signed call now comes from the VPS timer (scripts/vps-import-monitor.mjs, tests/vps-internal-jobs.test.mjs).

test('wiring: the import route reports live attempts, skips warm-up notices and offers the manual form on merchant errors', () => {
  const route = readFileSync(new URL('../app/api/import/route.ts', import.meta.url), 'utf8');
  assert.match(route, /manualEntryAvailable: true, orderByHand: canManuallyEnter, monitored/);
  assert.match(route, /async \(\{outcome, checkedAt\}\) => \{[\s\S]*?kind: 'ok', quiet: warm/);
  const flights = readFileSync(new URL('../lib/importer/import-flight.ts', import.meta.url), 'utf8');
  assert.match(flights, /if \(inFlight\.get\(key\) === entry\) \{\s+remember\(key, outcome\);\s+await onChecked\?\.\(check\)/);
  assert.match(route, /!isSupportedStoreHost\(host\) && !warm\) monitorImport/);
  assert.match(route, /replay: true/);
  const clipboard = readFileSync(new URL('../app/use-clipboard-link.ts', import.meta.url), 'utf8');
  assert.match(clipboard, /JSON\.stringify\(\{url:link,warm:true\}\)/);
  const page = readFileSync(new URL('../app/global-link-order.tsx', import.meta.url), 'utf8');
  assert.match(page, /Мы уже знаем о проблеме и можем связаться с вами\./);
  assert.match(page, /setSourceCheckStatus\(byHand\?'manual':'failed'\)/, 'a store that could not answer opens the orderable hand-filled form');
  const server = readFileSync(new URL('../lib/market/import-monitor-server.ts', import.meta.url), 'utf8');
  assert.match(server, /operator\(user\.email\)/, 'the owner\'s own imports are not reported as a customer');
});
