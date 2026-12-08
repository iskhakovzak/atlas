import test from 'node:test';
import assert from 'node:assert/strict';
import { TG_LOGIN_TTL_MS, botCommands, botLinks, botLang, botLoginPrompt, classifyBotFailure, decodeLoginRequest, deviceOf, encodeLoginRequest, loginCodes, loginRequestLine, parseBotUpdate, placeOf, telegramPublicCommandMenus, validStartToken } from '../lib/auth/telegram-bot.ts';

const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz012-_9';
const from = { id: 123456789, is_bot: false, first_name: 'Zarina', last_name: 'Karimova', language_code: 'uz' };

test('the button opens the app: t.me on phones, tg:// on computers, with the one-time token', () => {
  assert.ok(validStartToken(token));
  assert.equal(validStartToken('short'), false);
  assert.equal(validStartToken(token + '!'), false);
  assert.deepEqual(botLinks('atlas_log_in_bot', token), { app: `tg://resolve?domain=atlas_log_in_bot&start=${token}`, web: `https://t.me/atlas_log_in_bot?start=${token}` });
});

test('/start with a token in a private chat asks to confirm; a group, a bot or a broken token does not', () => {
  const start = (text, chat = { id: 5, type: 'private' }, sender = from) => parseBotUpdate({ message: { chat, from: sender, text } });
  assert.deepEqual(start(`/start ${token}`), { kind: 'start', chatId: 5, token, lang: 'uz' });
  assert.deepEqual(start('/start'), { kind: 'start', chatId: 5, token: undefined, lang: 'uz' });
  assert.equal(start(`/start ${token}`).token, token);
  assert.equal(start('/start bad!token').token, undefined);
  assert.equal(start(`/start ${token}`, { id: -1, type: 'group' }), null);
  assert.equal(start(`/start ${token}`, undefined, { ...from, is_bot: true }), null);
  // Any other text gets the "the bot does not read replies" answer (rate-limited in the webhook), not silence.
  assert.deepEqual(start('hello'), { kind: 'text', chatId: 5, subject: 'tg:123456789', lang: 'uz' });
});

test('/stop and /start notify name the Telegram account that wrote, never anything from the text', () => {
  const say = (text, chat = { id: 123456789, type: 'private' }, sender = from) => parseBotUpdate({ message: { chat, from: sender, text } });
  assert.deepEqual(say('/stop'), { kind: 'stop', chatId: 123456789, subject: 'tg:123456789', lang: 'uz' });
  assert.deepEqual(say('/stop@atlas_log_in_bot'), { kind: 'stop', chatId: 123456789, subject: 'tg:123456789', lang: 'uz' });
  assert.equal(say('/STOP').kind, 'stop');
  assert.deepEqual(say('/start notify'), { kind: 'notify', chatId: 123456789, subject: 'tg:123456789', lang: 'uz', plain: false });
  assert.equal(say('/start@atlas_log_in_bot notify').kind, 'notify');
  // "/stop now", "/stop please" or a plain "stop"/"стоп": whoever writes it wants the notices off — still only
  // for the Telegram that wrote, whatever the rest of the text names.
  for (const text of ['/stop now', '/stop please', '/stop tg:999', '/stop\nспасибо', 'stop', 'Стоп', 'STOP!'])
    assert.deepEqual(say(text), { kind: 'stop', chatId: 123456789, subject: 'tg:123456789', lang: 'uz' }, text);
  for (const text of ['/stopped', 'stop it', 'не стоп', '/stops']) assert.equal(say(text).kind, 'text', text);
  // "/start tg:999" is just a start without a token: no other account can be named from the chat.
  assert.equal(say('/start tg:999').kind, 'start');
  assert.equal(say('/start tg:999').token, undefined);
  assert.equal(say('/stop', { id: -100, type: 'group' }), null);
  assert.equal(say('/stop', undefined, { ...from, is_bot: true }), null);
  assert.equal(say('/stop', undefined, { is_bot: false, first_name: 'X' }), null);
});

test('Bot API failures are told apart by their description: only "not started" and "blocked" stop the notices', () => {
  assert.deepEqual(classifyBotFailure({ status: 429, description: 'Too Many Requests: retry after 3', retryAfter: 3 }), { kind: 'rate', retryAfter: 3 });
  assert.deepEqual(classifyBotFailure({ status: 400, description: 'Bad Request: chat not found' }), { kind: 'not-started' });
  assert.deepEqual(classifyBotFailure({ status: 403, description: "Forbidden: bot can't initiate conversation with a user" }), { kind: 'not-started' });
  assert.deepEqual(classifyBotFailure({ status: 400, description: 'Bad Request: PEER_ID_INVALID' }), { kind: 'not-started' });
  assert.deepEqual(classifyBotFailure({ status: 403, description: 'Forbidden: bot was blocked by the user' }), { kind: 'blocked' });
  assert.deepEqual(classifyBotFailure({ status: 403, description: 'Forbidden: user is deactivated' }), { kind: 'blocked' });
  assert.deepEqual(classifyBotFailure({ status: 403 }), { kind: 'blocked' });
  // Atlas's own formatting mistakes never turn a customer's notices off.
  assert.deepEqual(classifyBotFailure({ status: 400, description: "Bad Request: can't parse entities: Unsupported start tag" }), { kind: 'bad-request' });
  assert.deepEqual(classifyBotFailure({ status: 400, description: 'Bad Request: BUTTON_URL_INVALID' }), { kind: 'bad-request' });
  assert.deepEqual(classifyBotFailure({ status: 400, description: 'Bad Request: message is too long' }), { kind: 'bad-request' });
  for (const status of [0, 401, 404, 500, 502]) assert.deepEqual(classifyBotFailure({ status }), { kind: 'unavailable' });
});

test('the public and private command scopes both expose the interactive shortcuts', () => {
  const commands=['start','orders','parcel','link','cart','tickets','help','settings','language','stop'];
  for (const key of ['default', 'ru', 'uz', 'oz', 'en']) assert.deepEqual(botCommands[key].map(item => item.command),commands);
  assert.equal(botCommands.default[0].description, botCommands.uz[0].description);
  assert.match(botCommands.oz[0].description,/[А-Яа-я]/);
  assert.equal(botLang('uz-Cyrl-UZ'),'oz');
  const menus=telegramPublicCommandMenus();
  for(const scope of ['default','all_private_chats']){
    assert.deepEqual(menus.filter(menu=>menu.scope.type===scope).map(menu=>menu.language_code),[undefined,'ru','uz','en']);
  }
  for (const list of Object.values(botCommands)) for (const item of list) assert.ok(item.description.length >= 3 && item.description.length <= 256);
});

test('the confirm tap carries who confirmed; anything else is ignored', () => {
  const tap = (data) => parseBotUpdate({ callback_query: { id: 'cb1', from, data, message: { message_id: 9, chat: { id: 5, type: 'private' } } } });
  assert.deepEqual(tap('ok:' + token + ':47'), { kind: 'confirm', callbackId: 'cb1', chatId: 5, messageId: 9, token, code: '47', lang: 'uz', user: { id: '123456789', name: 'Zarina Karimova' }, media: false });
  // A button from a message sent before the codes carries none: it can never match.
  assert.equal(tap('ok:' + token).code, '');
  // The welcome animation's message is edited by its caption.
  const onAnimation = parseBotUpdate({ callback_query: { id: 'cb2', from, data: 'ok:' + token + ':47', message: { message_id: 10, chat: { id: 5, type: 'private' }, animation: { file_id: 'x' }, caption: 'Вход' } } });
  assert.equal(onAnimation.media, true);
  assert.equal(tap('no:' + token), null);
  assert.equal(tap('ok:x'), null);
  for (const data of ['ok:' + token + ':4', 'ok:' + token + ':470', 'ok:' + token + ':ab', 'ok:' + token + ':47:1']) assert.equal(tap(data), null, data);
  assert.equal(parseBotUpdate(null), null);
  assert.equal(botLang('en-GB'), 'en');
  assert.equal(botLang(undefined), 'ru');
});

test('a sign-in carries a two-digit code and three other codes; the bot names when and from what it started', () => {
  assert.equal(TG_LOGIN_TTL_MS, 3 * 60 * 1000);
  for (let run = 0; run < 200; run++) {
    const { code, options } = loginCodes();
    assert.match(code, /^[1-9]\d$/);
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes(code));
  }
  assert.equal(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), 'Chrome, Windows');
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari, iOS');
  assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 YaBrowser/24.10 Mobile Safari/537.36'), 'Yandex Browser, Android');
  assert.equal(deviceOf('<b>evil</b>'), undefined, 'only known names, never the raw header');
  assert.equal(deviceOf(null), undefined);
  assert.deepEqual(placeOf({ city: 'Tashkent', country: 'uz' }), { city: 'Tashkent', country: 'UZ' });
  assert.deepEqual(placeOf({ city: '<script>', country: 'XX' }), {});
  assert.deepEqual(placeOf(undefined), {}, 'the VPS has no request.cf: no place');
  assert.deepEqual(placeOf(new Headers({ 'cf-ipcity': 'Tashkent' })), {}, 'headers a visitor can send are never read');
  const at = Date.UTC(2026, 11, 8, 9, 5);
  const request = { code: '47', options: ['12', '47', '83', '29'], at, device: 'Chrome, Windows', city: 'Tashkent', country: 'UZ' };
  assert.deepEqual(decodeLoginRequest(encodeLoginRequest(request)), request);
  for (const broken of [null, '', '{}', 'not json', JSON.stringify({ ...request, code: '7' }), JSON.stringify({ ...request, options: ['12', '83', '29', '11'] }), JSON.stringify({ ...request, options: ['47'] })])
    assert.equal(decodeLoginRequest(broken), null, String(broken));
  assert.equal(loginRequestLine(request, 'ru'), '14:05 · Chrome, Windows · Tashkent, Узбекистан');
  assert.equal(loginRequestLine({ code: '47', options: request.options, at }, 'en'), '14:05');
  const prompt = botLoginPrompt('ru', false, request, token);
  assert.match(prompt.text, /^<b>Вход на сайт Atlas<\/b>\n\nЗапрос: 14:05 · Chrome, Windows · Tashkent, Узбекистан\n\nНажмите код/);
  assert.match(prompt.text, /код вам прислали в сообщении — ничего не нажимайте/);
  assert.deepEqual(prompt.replyMarkup.inline_keyboard, [request.options.map(option => ({ text: option, callback_data: `ok:${token}:${option}` }))]);
  for (const data of prompt.replyMarkup.inline_keyboard[0].map(button => button.callback_data)) assert.ok(Buffer.byteLength(data) <= 64, 'Telegram callback_data limit');
  assert.match(botLoginPrompt('uz', true, request, token).text, /^<b>Telegramni Atlas kabinetiga bog‘lash<\/b>\n\nSo‘rov: 14:05/);
  assert.match(botLoginPrompt('oz', false, request, token).text, /Сўров: 14:05/);
  assert.match(botLoginPrompt('en', true, request, token).text, /attach your Telegram to another account/);
});
