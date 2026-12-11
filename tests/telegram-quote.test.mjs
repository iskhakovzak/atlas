// "Count it with an operator" (owner, 11.12.2026): a link the site could not price goes to the operator in Telegram
// with one tap — the page registers it (app/api/import/quote/route.ts) and the bot hands it over on /start q_<id>.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {routeHarness} from './support/route-harness.mjs';
import {commerceCopy, parseCommerceUpdate, quoteIdPattern, telegramQuoteUrl} from '../lib/market/telegram-commerce.ts';
import {quoteLink} from '../lib/market/quote-request.ts';
import {digestMessage} from '../lib/market/import-monitor.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const id = '0f3c2b1a-9d8e-4c7b-a6f5-e4d3c2b1a098';
const tg = (chat, text) => ({message: {message_id: 700 + text.length, chat: {id: chat, type: 'private'}, from: {id: chat, first_name: 'Buyer', language_code: 'ru'}, text}});

test('only a real store address is registered for a manual quote', () => {
  assert.equal(quoteLink('https://www.amazon.com/dp/B0TEST1234?th=1')?.hostname, 'www.amazon.com');
  assert.equal(quoteLink('Смотрите https://www.zara.com/uz/ru/item-p1.html')?.hostname, 'www.zara.com');
  for (const bad of ['javascript:alert(1)', 'https://user:pass@shop.example.com/x', 'https://atlasmarket.uz/catalog', 'кроссовки nike', 'https://localhost/x']) {
    assert.equal(quoteLink(bad), null, bad);
  }
});

test('the bot reads /start q_<id> as a quote request, and the site builds that link only for a valid bot and id', () => {
  assert.match(id, quoteIdPattern);
  assert.deepEqual(parseCommerceUpdate(tg(5, '/start q_' + id)), {subject: 'tg:5', name: 'Buyer', username: '', lang: 'ru', kind: 'quote', messageId: 700 + ('/start q_' + id).length, quote: id});
  assert.notEqual(parseCommerceUpdate(tg(5, '/start q_not-a-uuid'))?.kind, 'quote');
  assert.equal(telegramQuoteUrl('atlas_test_bot', id), 'https://t.me/atlas_test_bot?start=q_' + id);
  assert.equal(('q_' + id).length <= 64, true, 'Telegram allows 64 characters in start');
  assert.equal(telegramQuoteUrl('x', id), null);
  assert.equal(telegramQuoteUrl('atlas_test_bot', 'nope'), null);
  // The promise is kept honest: "during the day, usually".
  assert.match(commerceCopy.ru.quoteReceived, /днём обычно за 15 минут/);
  assert.match(commerceCopy.oz.quoteReceived, /15/);
});

test('the daily summary tells offered quotes from the ones sent to the operator', () => {
  const text = digestMessage('10.12.2026', [
    {host: 'www.amazon.com', kind: 'quote-offered', count: 3},
    {host: 'www.amazon.com', kind: 'quote', count: 1},
    {host: 'www.amazon.com', kind: 'failed', count: 4},
  ], [], Date.now());
  assert.match(text, /Расчёт вручную в Telegram: предложили 4, отправили 1 — amazon.com ×1/);
  assert.match(text, /не удалось: 4/);
  assert.doesNotMatch(digestMessage('10.12.2026', [{host: 'www.amazon.com', kind: 'ok', count: 2}], [], Date.now()), /Расчёт вручную/);
});

test('the page registers the link, the bot hands it to the operator once and tells the customer when to expect the answer', async (t) => {
  const h = routeHarness({TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_BOT_USERNAME: 'atlas_test_bot', ATLAS_TELEGRAM_NOTICES: 'on', ATLAS_MONITOR_TELEGRAM: '112200'});
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const endpoint = new URL(String(url));
    assert.equal(endpoint.hostname, 'api.telegram.org');
    sent.push({method: endpoint.pathname.split('/').at(-1), body: JSON.parse(init.body)});
    return Response.json({ok: true, result: {message_id: 9000 + sent.length}});
  });
  const [quote, webhook] = await Promise.all([h.route('app/api/import/quote/route.ts'), h.route('app/api/auth/telegram/webhook/route.ts')]);
  const link = 'https://www.amazon.com/dp/B0QUOTE123';
  assert.equal((await h.call(quote.POST, {method: 'POST', body: {url: 'кроссовки'}})).status, 400);
  const asked = await h.call(quote.POST, {method: 'POST', body: {url: link}});
  assert.equal(asked.status, 200);
  const {id: quoteId} = await asked.json();
  assert.match(quoteId, quoteIdPattern);
  const stored = () => h.db.sqlite.prepare('SELECT kind,reason,url,user_id FROM market_import_outcomes WHERE id=?').get(quoteId);
  assert.deepEqual({...stored()}, {kind: 'quote', reason: 'offered', url: link, user_id: null});

  const secret = createHash('sha256').update('telegram-webhook:' + h.env.ATLAS_AUTH_SECRET + ':fake').digest('hex').slice(0, 48);
  const post = (body) => h.call(webhook.POST, {method: 'POST', headers: {'x-telegram-bot-api-secret-token': secret}, body});
  await post(tg(333444, '/start q_' + quoteId));
  await h.settle();
  const messages = h.db.sqlite.prepare("SELECT text FROM market_telegram_messages WHERE subject='tg:333444' AND author='customer'").all();
  assert.equal(messages.length, 1, 'the link reached the operator as the customer\'s message');
  assert.match(messages[0].text, /Посчитайте, пожалуйста, вручную[\s\S]*https:\/\/www\.amazon\.com\/dp\/B0QUOTE123/);
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_tickets WHERE subject='tg:333444' AND status='open'").get().n, 1);
  assert.equal(stored().reason, 'sent');
  const toCustomer = sent.filter((row) => String(row.body.chat_id) === '333444' && typeof row.body.text === 'string');
  assert.ok(toCustomer.some((row) => row.body.text.includes('днём обычно за 15 минут')), 'the customer hears when to expect the answer');
  assert.equal(toCustomer.some((row) => /Автоответ/.test(row.body.text)), false, 'no FAQ auto-answer for a quote');

  // The same button again: no second message for the operator, the same reassurance for the customer.
  await post(tg(333444, '/start  q_' + quoteId));
  await post({message: {...tg(333444, '/start q_' + quoteId).message, message_id: 999}});
  await h.settle();
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE subject='tg:333444' AND author='customer'").get().n, 1);

  // An unknown id asks for the link instead.
  const before = sent.length;
  await post(tg(555666, '/start q_' + id));
  await h.settle();
  assert.ok(sent.slice(before).some((row) => String(row.body.chat_id) === '555666'), 'the bot answers');
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE subject='tg:555666' AND author='customer'").get().n, 0);
});

test('a failed calculation offers the operator in Telegram first, entering the details oneself second', () => {
  const page = source('app/global-link-order.tsx');
  assert.match(page, /const quoteHref=useTelegramQuote\(source,!checking&&\(sourceCheckStatus==='manual'\|\|sourceCheckStatus==='failed'\),telegramBot,lang\);/);
  // Both failure notices: the Telegram way out above "Или сами: …".
  assert.equal(page.match(/\{quoteHref && <QuoteViaTelegram href=\{quoteHref\} tx=\{tx\}\/>\}\r?\n\s*<p>\{quoteHref \? tx\('Или сами:/g)?.length, 2);
  assert.match(page, /sourceCheckStatus === "failed" && !soldOutAtStore && quoteHref && <QuoteViaTelegram/);
  const button = source('app/quote-telegram.tsx');
  assert.match(button, /fetch\('\/api\/import\/quote'/);
  assert.match(button, /const target = href \?\? help;/, 'the help chat when the link cannot be registered');
  assert.match(button, /target="_blank" rel="noopener noreferrer"/);
});
