import {toCyrillic,withCyrillic} from '../market/uz-cyrl.ts';
/**
 * Sign-in through the Atlas Telegram bot (owner, 6 October 2026): the button opens the Telegram app with a
 * one-time start token, the bot asks to confirm, and the page that started it signs in by itself.
 * The token is bound to the browser that asked for it (a secret cookie): only that page ever gets the session.
 * The link itself proves nothing about who taps (audit, 8 December 2026): a link forwarded to someone else
 * shows them the same question in their own Telegram, and their tap would sign the SENDER's browser in to the
 * tapper's account (or attach the tapper's Telegram to the sender's account). So the page shows a two-digit
 * code while it waits, and the bot offers four codes with the time, device and approximate place of the
 * request: only the code on that page confirms, any other cancels the token, and a token lives 3 minutes.
 * Someone who was only sent the link never saw the page and cannot know the code; a sender who also passes the
 * code on is what the bot's warning ("the code was sent to you in a message — tap nothing") is for.
 * Pure helpers; the database and Bot API calls live in lib/auth/server.ts.
 */
export const TG_LOGIN_COOKIE = '__Host-atlas_tg';
export const TG_LOGIN_TTL_MS = 3 * 60 * 1000;
/** market_settings key set once the operator connects the bot's webhook in the admin. */
export const TG_BOT_SETTING = 'telegram-bot';
/** The welcome animation the bot sends first (public/telegram), and the market_settings key of its Telegram file_id. */
export const TG_WELCOME_ANIMATION = '/telegram/atlas-welcome.mp4';
export const TG_ANIMATION_SETTING = 'telegram-bot-animation';
export const TG_CHALLENGE_KINDS = ['telegram-bot', 'telegram-link'] as const;
export type TgChallengeKind = typeof TG_CHALLENGE_KINDS[number];

/** randomToken(24): 32 base64url characters, inside Telegram's start limit (64 of A-Z a-z 0-9 _ -). */
export function validStartToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value);
}
/** The app link (Telegram Desktop or the phone app) and the t.me link that opens the app or its web page. */
export function botLinks(bot: string, token: string) {
  return { app: `tg://resolve?domain=${encodeURIComponent(bot)}&start=${token}`, web: `https://t.me/${encodeURIComponent(bot)}?start=${token}` };
}

/**
 * What the bot shows about one sign-in (kept in the challenge row's return_to): the code on the page, the four
 * buttons in their order, when it started, the browser and system named by the starting request and its place
 * when the edge names one. Never an IP address.
 */
export type BotLoginRequest = { code: string; options: string[]; at: number; device?: string; city?: string; country?: string };

const secureIndex = (size: number) => crypto.getRandomValues(new Uint32Array(1))[0] % size;
/** The code (10–99) and three other codes, shuffled: the buttons the bot offers. */
export function loginCodes(random: (size: number) => number = secureIndex): { code: string; options: string[] } {
  const code = String(10 + random(90)), options = new Set([code]);
  while (options.size < 4) options.add(String(10 + random(90)));
  const list = [...options];
  for (let i = list.length - 1; i > 0; i--) { const j = random(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return { code, options: list };
}

/** "Chrome, Windows" from the User-Agent: only known names, so nothing the visitor typed reaches the bot's message. */
export function deviceOf(userAgent: string | null | undefined): string | undefined {
  const ua = userAgent ?? '';
  const browser = /YaBrowser\//.test(ua) ? 'Yandex Browser' : /Edg(?:e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari' : '';
  const system = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, system].filter(Boolean).join(', ') || undefined;
}

/**
 * The approximate place of the request from the Workers runtime's `request.cf` (Cloudflare fills it; a visitor
 * cannot). Headers are not read: behind the VPS's Caddy a visitor could send any "CF-IPCity" and pick the place
 * the bot shows. Without `cf` (the VPS) the bot shows the time and the device only.
 */
export function placeOf(cf: unknown): { city?: string; country?: string } {
  const edge = cf && typeof cf === 'object' ? cf as { city?: unknown; country?: unknown } : {};
  const city = typeof edge.city === 'string' ? edge.city.trim() : '';
  const country = typeof edge.country === 'string' ? edge.country.trim().toUpperCase() : '';
  return {
    ...(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]{0,39}$/u.test(city) ? { city } : {}),
    ...(/^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1' ? { country } : {}),
  };
}

export const encodeLoginRequest = (request: BotLoginRequest) => JSON.stringify(request);
export function decodeLoginRequest(value: string | null | undefined): BotLoginRequest | null {
  try {
    const data = JSON.parse(value ?? '') as Partial<BotLoginRequest>;
    const code = /^\d{2}$/;
    if (typeof data?.code !== 'string' || !code.test(data.code) || !Array.isArray(data.options) || data.options.length !== 4
      || !data.options.every(option => typeof option === 'string' && code.test(option)) || !data.options.includes(data.code) || typeof data.at !== 'number') return null;
    const text = (field: unknown) => typeof field === 'string' && field.length <= 40 ? field : undefined;
    return { code: data.code, options: data.options, at: data.at, device: text(data.device), city: text(data.city), country: text(data.country) };
  } catch { return null; }
}

const htmlText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function countryName(code: string, lang: BotLanguage) {
  try { return new Intl.DisplayNames([lang === 'oz' ? 'uz-Cyrl' : lang], { type: 'region' }).of(code) ?? code; } catch { return code; }
}
/** "14:05 · Chrome, Windows · Tashkent, Uzbekistan": the start time in Tashkent, the device and the place. */
export function loginRequestLine(request: BotLoginRequest, lang: BotLanguage) {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(request.at);
  const place = [request.city, request.country && countryName(request.country, lang)].filter(Boolean).join(', ');
  return [time, request.device, place].filter(Boolean).map(part => htmlText(String(part))).join(' · ');
}

/** The bot's question for a pending sign-in (or attachment): what was asked, from where, and the four code buttons. */
export function botLoginPrompt(lang: BotLanguage, link: boolean, request: BotLoginRequest, token: string) {
  const t = botText[lang];
  const text = [link ? t.linkConfirm : t.confirm, `${t.request}: ${loginRequestLine(request, lang)}`, link ? t.linkPick : t.pick, link ? t.linkWarning : t.warning].join('\n\n');
  return { text, replyMarkup: { inline_keyboard: [request.options.map(option => ({ text: option, callback_data: `ok:${token}:${option}` }))] } };
}

export const botLanguages = ['ru', 'uz', 'oz', 'en'] as const;
export type BotLanguage = typeof botLanguages[number];
export function isBotLanguage(value:unknown):value is BotLanguage {
  return typeof value==='string' && (botLanguages as readonly string[]).includes(value);
}
export function botLang(code: unknown): BotLanguage {
  const value = typeof code === 'string' ? code.toLowerCase() : '';
  if (value==='oz'||/^uz[-_]cyrl(?:[-_]|$)/.test(value)) return 'oz';
  return value.startsWith('uz') ? 'uz' : value.startsWith('en') ? 'en' : 'ru';
}
export const botText = /*@__PURE__*/withCyrillic({
  ru: {
    confirm: '<b>Вход на сайт Atlas</b>',
    linkConfirm: '<b>Привязка Telegram к кабинету Atlas</b>',
    request: 'Запрос',
    pick: 'Нажмите код, который сейчас показан на сайте Atlas, — сайт откроется сам.',
    linkPick: 'Нажмите код, который сейчас показан на сайте Atlas.',
    warning: '⚠️ Если вы не начинали вход сами или код вам прислали в сообщении — ничего не нажимайте: так чужой человек пытается войти в ваш аккаунт.',
    linkWarning: '⚠️ Если вы не начинали привязку сами или код вам прислали в сообщении — ничего не нажимайте: так ваш Telegram пытаются привязать к чужому кабинету.',
    wrongCode: 'Код не совпал — вход отменён. Если это были вы, вернитесь на сайт: там уже новый код.',
    wrongToast: 'Код не совпал',
    done: '✅ <b>Вы вошли в Atlas</b>\n\nВернитесь в браузер — страница уже открывается.',
    linked: '✅ <b>Telegram привязан к кабинету</b>\n\nВернитесь в браузер.',
    expired: 'Ссылка для входа устарела. Вернитесь на сайт и нажмите «Войти через Telegram» ещё раз.',
    hello: '<b>Atlas — покупки в магазинах мира с доставкой в Ташкент</b>\n\nЧтобы войти, откройте сайт и нажмите «Войти через Telegram».',
    open: 'Открыть Atlas',
    menu: 'Главное меню бота',
    toast: 'Вход подтверждён',
  },
  uz: {
    confirm: '<b>Atlas saytiga kirish</b>',
    linkConfirm: '<b>Telegramni Atlas kabinetiga bog‘lash</b>',
    request: 'So‘rov',
    pick: 'Atlas saytida hozir ko‘rsatilgan kodni bosing — sayt o‘zi ochiladi.',
    linkPick: 'Atlas saytida hozir ko‘rsatilgan kodni bosing.',
    warning: '⚠️ Kirishni o‘zingiz boshlamagan bo‘lsangiz yoki kodni sizga xabarda yuborishgan bo‘lsa, hech narsa bosmang: begona odam akkauntingizga kirishga urinmoqda.',
    linkWarning: '⚠️ Bog‘lashni o‘zingiz boshlamagan bo‘lsangiz yoki kodni sizga xabarda yuborishgan bo‘lsa, hech narsa bosmang: Telegramingizni begona kabinetga bog‘lashga urinishmoqda.',
    wrongCode: 'Kod mos kelmadi — kirish bekor qilindi. Bu siz bo‘lsangiz, saytga qayting: u yerda yangi kod bor.',
    wrongToast: 'Kod mos kelmadi',
    done: '✅ <b>Atlasga kirdingiz</b>\n\nBrauzerga qayting — sahifa allaqachon ochilmoqda.',
    linked: '✅ <b>Telegram kabinetga bog‘landi</b>\n\nBrauzerga qayting.',
    expired: 'Kirish havolasi eskirgan. Saytga qaytib, «Telegram orqali kirish»ni yana bosing.',
    hello: '<b>Atlas — dunyo do‘konlaridan Toshkentga yetkazib berish bilan xaridlar</b>\n\nKirish uchun saytni ochib, «Telegram orqali kirish»ni bosing.',
    open: 'Atlasni ochish',
    menu: 'Bot bosh menyusi',
    toast: 'Kirish tasdiqlandi',
  },
  en: {
    confirm: '<b>Signing in to Atlas</b>',
    linkConfirm: '<b>Attaching Telegram to your Atlas account</b>',
    request: 'Request',
    pick: 'Tap the code shown on the Atlas site right now — the site opens by itself.',
    linkPick: 'Tap the code shown on the Atlas site right now.',
    warning: '⚠️ If you did not start signing in yourself, or someone sent you the code in a message, do not tap anything: someone else is trying to get into your account.',
    linkWarning: '⚠️ If you did not start this yourself, or someone sent you the code in a message, do not tap anything: someone is trying to attach your Telegram to another account.',
    wrongCode: 'The code did not match — sign-in cancelled. If it was you, go back to the site: a new code is waiting there.',
    wrongToast: 'The code did not match',
    done: '✅ <b>You are signed in to Atlas</b>\n\nGo back to the browser — the page is already opening.',
    linked: '✅ <b>Telegram is attached to your account</b>\n\nGo back to the browser.',
    expired: 'This sign-in link has expired. Go back to the site and tap “Sign in with Telegram” again.',
    hello: '<b>Atlas — shopping from stores worldwide with delivery to Tashkent</b>\n\nTo sign in, open the site and tap “Sign in with Telegram”.',
    open: 'Open Atlas',
    menu: 'Bot main menu',
    toast: 'Sign-in confirmed',
  },
}) satisfies Record<BotLanguage, Record<string, string>>;

export type BotUpdate =
  | { kind: 'start'; chatId: number; token?: string; lang: BotLanguage }
  /** `code` is the button pressed; '' from a message sent before the codes (8.12.2026), which never confirms. */
  | { kind: 'confirm'; callbackId: string; chatId: number; messageId: number; token: string; code: string; lang: BotLanguage; user: { id: string; name: string; username?: string }; media: boolean }
  // Order notices (lib/market/telegram-notices-server.ts). `subject` is the sender's "tg:<id>".
  /** Plain /start too: it completes a "Turn on" pressed on the site within the last 30 minutes. */
  | { kind: 'notify'; chatId: number; subject: string; lang: BotLanguage; plain: boolean }
  | { kind: 'stop'; chatId: number; subject: string; lang: BotLanguage }
  /** Any other text: the bot does not read replies and points to support (at most once an hour per chat). */
  | { kind: 'text'; chatId: number; subject: string; lang: BotLanguage };

// Owner, 29.11.2026: the parcel, link-estimate and cart shortcuts sit next to the orders; the same six actions are on
// the persistent keyboard (lib/market/telegram-menu.ts replyKeyboard).
const commands=['start','orders','parcel','link','cart','tickets','help','settings','language','stop'] as const;
type Descriptions=readonly string[]&{length:typeof commands.length};
const commandList=(descriptions:Descriptions) =>
  commands.map((command,index)=>({command,description:descriptions[index]}));
const uzCommands=commandList(['Bosh menyu','Buyurtmalarim','Posilka qayerda','Havola bo‘yicha narx hisobi','Savat','Murojaatlarim','Yordam','Sozlamalar','Tilni o‘zgartirish','Buyurtma bildirishnomalarini o‘chirish']);
export const botCommands = {
  default: uzCommands,
  ru: commandList(['Главное меню','Мои заказы','Где посылка','Посчитать товар по ссылке','Корзина','Мои обращения','Помощь Atlas','Настройки','Сменить язык','Выключить уведомления о заказах']),
  uz: uzCommands,
  oz: uzCommands.map(item=>({...item,description:toCyrillic(item.description)})),
  en: commandList(['Main menu','My orders','Parcel status','Price a product link','Cart','My support tickets','Atlas help','Settings','Change language','Turn off order notifications']),
};
/** Bumped when the command list or the persistent keyboard changes: each chat gets them again once. */
export const telegramMenuVersion=2;

/** Telegram's public command locales use two-letter ISO codes. Uzbek Cyrillic is picked in a private chat. */
export function telegramPublicCommandMenus() {
  return (['default','all_private_chats'] as const).flatMap(type=>
    (['default','ru','uz','en'] as const).map(language=>({
      scope:{type}, ...(language==='default'?{}:{language_code:language}), commands:botCommands[language],
    })),
  );
}

/**
 * The Telegram an account's order notices may go to, from the rows already read (lib/auth/server.ts
 * telegramConsentSubject). An account created with Telegram ("tg:<id>") uses its own unless that Telegram was
 * since attached to another account. Any other account needs exactly one attached Telegram, attached no later
 * than the consent (`since`): a Telegram attached after it — a re-link, someone else's — needs a new consent.
 */
export function consentSubject(userId: string, rows: { attachedElsewhere?: boolean; links?: readonly { subject: string; created_at: number }[] }, since?: number): string | null {
  if (userId.startsWith('tg:')) return rows.attachedElsewhere ? null : userId;
  const links = (rows.links ?? []).filter((link) => link.subject.startsWith('tg:'));
  if (links.length !== 1) return null;
  return since !== undefined && !(links[0].created_at <= since) ? null : links[0].subject;
}

/** Why the Bot API refused a message, read from its description (not the code alone). */
export type BotFailure = { kind: 'blocked' | 'not-started' | 'rate' | 'bad-request' | 'unavailable'; retryAfter?: number };
/**
 * blocked — the person blocked the bot or deleted their account; not-started — the bot may not write first
 * (no Start yet) or the chat is unknown; rate — Telegram asks to wait; unavailable — network, timeout,
 * Telegram's own error or a bad token (not the customer's doing); bad-request — anything else, such as
 * HTML Telegram could not parse: that is Atlas's mistake and never turns a customer's notices off.
 */
export function classifyBotFailure(reply: { status: number; description?: string; retryAfter?: number }): BotFailure {
  const text = (reply.description ?? '').toLowerCase();
  if (reply.status === 429) return { kind: 'rate', ...(reply.retryAfter !== undefined ? { retryAfter: reply.retryAfter } : {}) };
  if (/chat not found|can't initiate conversation|can.t initiate|peer_id_invalid/.test(text)) return { kind: 'not-started' };
  if (/blocked by the user|user is deactivated|bot was kicked/.test(text)) return { kind: 'blocked' };
  if (reply.status === 403) return { kind: 'blocked' };
  if (reply.status === 0 || reply.status === 401 || reply.status === 404 || reply.status >= 500) return { kind: 'unavailable' };
  return { kind: 'bad-request' };
}

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | undefined => value && typeof value === 'object' ? value as Raw : undefined;
function person(from: Raw | undefined) {
  if (!from || !/^\d{1,20}$/.test(String(from.id ?? '')) || from.is_bot === true) return undefined;
  const name = [from.first_name, from.last_name].filter(value => typeof value === 'string' && value.trim()).join(' ').slice(0, 120);
  const username = typeof from.username === 'string' ? from.username.slice(0, 64) : '';
  return { id: String(from.id), name: name || (username ? '@' + username : ''), ...(/^[a-z0-9_]{4,32}$/i.test(username)?{username}:{}) };
}

/**
 * What the bot has to answer in a private chat: /start with or without a token, /start notify, /stop, any
 * other text, or the confirm tap.
 */
export function parseBotUpdate(update: unknown): BotUpdate | null {
  const root = obj(update);
  const message = obj(root?.message);
  const chat = obj(message?.chat);
  if (message && chat?.type === 'private' && typeof chat.id === 'number' && typeof message.text === 'string') {
    const from = person(obj(message.from));
    if (!from) return null;
    const text = message.text.trim(), lang = botLang(obj(message.from)?.language_code), subject = 'tg:' + from.id;
    // "/stop", "/stop please", "/stop@bot", or just the word "stop"/"стоп": whoever writes it wants the notices off.
    if (/^\/stop(?:@\w+)?(?:\s[\s\S]*)?$/i.test(text) || /^(?:stop|стоп)[.!]*$/i.test(text)) return { kind: 'stop', chatId: chat.id, subject, lang };
    const match = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/.exec(text);
    if (!match) return { kind: 'text', chatId: chat.id, subject, lang };
    if (match[1] === 'notify') return { kind: 'notify', chatId: chat.id, subject, lang, plain: false };
    return { kind: 'start', chatId: chat.id, token: validStartToken(match[1]) ? match[1] : undefined, lang };
  }
  const callback = obj(root?.callback_query);
  const callbackMessage = obj(callback?.message);
  const callbackChat = obj(callbackMessage?.chat);
  const user = person(obj(callback?.from));
  const data = typeof callback?.data === 'string' ? callback.data : '';
  // "ok:<token>:<code>": the code button pressed. A bare "ok:<token>" is an older message's single button.
  const tap = /^ok:([A-Za-z0-9_-]{32})(?::(\d{2}))?$/.exec(data);
  const token = tap?.[1] ?? '';
  if (callback && user && typeof callback.id === 'string' && callbackChat?.type === 'private' && typeof callbackChat.id === 'number'
    && typeof callbackMessage?.message_id === 'number' && validStartToken(token))
    // A message with the welcome animation is edited by its caption, a plain one by its text.
    return { kind: 'confirm', callbackId: callback.id, chatId: callbackChat.id, messageId: callbackMessage.message_id, token, code: tap?.[2] ?? '', lang: botLang(obj(callback.from)?.language_code), user,
      media: Boolean(callbackMessage.animation || callbackMessage.video || callbackMessage.document || typeof callbackMessage.caption === 'string') };
  return null;
}
