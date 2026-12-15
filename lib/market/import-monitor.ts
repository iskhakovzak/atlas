import {telegramPublicProfile} from '../auth/telegram-contact.ts';
import {operatorCustomerPath} from './operator-links.ts';
import {ProductPageRequiredError} from '../importer/source-identity.ts';
import {storeFamilyRoot} from '../importer/stores.ts';

// Import monitor (owner, 30.10.2026): every live import that fails, and every link to a store Atlas does not
// read, is told to the owner's Telegram at once, with the customer's name and contact so the owner can call back.
// Repeats are thinned (8.12.2026, noticeGate): per store, reason and customer, guests together, a cap per hour.
// A store is marked down after 2 failures in a row (🔴) and up again on its next success (🟢); the gateway is
// probed every 10 minutes by the VPS timer (deploy/vps/atlas-import-monitor.timer). A summary goes out at 10:00 Tashkent.
// No Cloudflare imports here: the route passes the database and the sender (lib/market/import-monitor-server.ts).

export type MonitorStatement = {
  bind(...values: unknown[]): MonitorStatement;
  run(): Promise<unknown>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{results?: T[]}>;
};
export type MonitorDb = {prepare(sql: string): MonitorStatement};

/** How to reach the customer: what the account has (name, phone, email, Telegram). */
export type MonitorCustomer = {userId: string; name: string; phone?: string; email?: string; telegramId?: string; telegramUsername?: string};

export type MonitorDeps = {
  db: MonitorDb;
  /** One Telegram message (HTML) to the owner; never throws. */
  send: (html: string) => Promise<void>;
  now: number;
};

/** ok — the store answered; failed — a supported store did not; link — the link is not a product page;
 * unsupported — a store Atlas does not read; unverified — a store outside the list read once for the hand-filled form
 * (lib/importer/any-store.ts), counted only: the 10:00 summary names them, no message per link (8.12.2026). */
/** `quote`: a link the site could not price, handed to the operator in Telegram; `quote-offered`: the button shown, not
 * (yet) pressed (app/api/import/quote/route.ts; the summary query tells the two apart by the row's reason). */
export type ImportOutcomeKind = 'ok' | 'failed' | 'link' | 'unsupported' | 'unverified' | 'quote' | 'quote-offered';

export type ImportEvent = {
  host: string;
  url: string;
  kind: ImportOutcomeKind;
  reason?: string;
  /** Plain words for the owner: what happened, with the store's answer when there is one. */
  detail?: string;
  customer?: MonitorCustomer;
  /** Counted, but nobody is told about this customer: the clipboard warm-up and the operator's own imports. */
  quiet?: boolean;
  /** The same failure answered again from the last few seconds (no new attempt): told, never counted. */
  replay?: boolean;
};

const day = 24 * 60 * 60_000;
const keepMs = 30 * day;
const tashkentOffsetMs = 5 * 60 * 60_000;
const downKey = (host: string) => `import-monitor:down:${host}`;
export const gatewayHost = 'gateway';
const digestKey = 'import-monitor:digest';

/** What each importer reason means, in the owner's words. */
const reasonWords: Record<string, string> = {
  blocked: 'магазин заблокировал загрузку (защита от ботов)',
  network: 'не удалось связаться с магазином или со шлюзом',
  upstream: 'магазин ответил ошибкой',
  response: 'магазин отдал страницу, но без данных товара',
  redirect: 'магазин перенаправил на другую страницу',
  timeout: 'магазин или шлюз не ответил вовремя',
  incomplete: 'загрузилось не всё: нет цены, фото или вариантов',
  parse: 'Atlas не смог разобрать страницу товара (ошибка разбора)',
  'not-supported': 'магазина нет в списке Atlas',
  'share-link': 'ссылка «поделиться» не раскрылась в страницу товара',
  unknown: 'неизвестная ошибка загрузки',
};

/** Errors that are the link's fault (a removed or missing product), not the store's or Atlas's. */
const linkProblem = /не найдена|убрал карточку|Проверьте ссылку|Укажите другую ссылку|Ссылки на товары не найдены/i;

/**
 * Sorts an importer error: `pending` (Walmart still collecting) and `manual` (a store Atlas never reads) are not
 * failures and give undefined. `diagnostic` is describeImportDiagnostic's line (HTTP status, protection, attempts).
 */
export function classifyImportError(error: unknown, diagnostic = ''): Pick<ImportEvent, 'kind' | 'reason' | 'detail'> | undefined {
  if (error instanceof ProductPageRequiredError) return {kind: 'link', reason: 'product-page-required', detail: error.message};
  const value = error as {name?: string; message?: string; reason?: string} | undefined;
  const message = String(value?.message ?? error ?? '').slice(0, 300);
  if (value?.name === 'ManualEntryFallbackError') {
    const reason = value.reason ?? 'unknown';
    if (reason === 'pending' || reason === 'manual') return undefined;
    const words = reasonWords[reason] ?? reasonWords.unknown;
    return {kind: 'failed', reason, detail: capitalize(words) + (diagnostic ? ` (${diagnostic})` : '') + '.'};
  }
  if (value?.name === 'AbortError' || value?.name === 'TimeoutError') return {kind: 'failed', reason: 'timeout', detail: capitalize(reasonWords.timeout) + '.'};
  if (linkProblem.test(message)) return {kind: 'link', reason: 'link', detail: message};
  // Any other error still names itself, so the monitor never shows an empty reason.
  return {kind: 'failed', reason: 'error', detail: message || `${capitalize(reasonWords.unknown)} (${String(value?.name ?? typeof error)}).`};
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const storeName = (host: string) => host.replace(/^(?:www2?|shop|m)\./, '');

function minutesText(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}

/** The customer block: name and every way to reach them; a guest is said to be one. */
export function customerLines(customer?: MonitorCustomer) {
  if (!customer) return 'Покупатель: не вошёл в аккаунт';
  const telegram=telegramPublicProfile(customer.telegramUsername)
    ?? (customer.telegramId&&/^\d{1,20}$/.test(customer.telegramId)?'tg://user?id='+customer.telegramId:null);
  const profile=escapeHtml('https://atlasmarket.uz'+operatorCustomerPath(customer.userId));
  const ways = [
    customer.phone ? `📞 ${escapeHtml(customer.phone)}` : '',
    customer.email ? `✉️ ${escapeHtml(customer.email)}` : '',
    telegram ? `<a href="${telegram}">написать в Telegram</a>` : '',
  ].filter(Boolean);
  return [
    `Покупатель: ${escapeHtml(customer.name || customer.userId)}`,
    `<a href="${profile}">Открыть карточку клиента</a>`,
    ways.length ? ways.join(' · ') : 'Контакта нет',
  ].join('\n');
}

/** The message about one customer's attempt; firstToday marks a store nobody asked for earlier today. */
export function eventMessage(event: ImportEvent, firstToday = false) {
  const store = escapeHtml(storeName(event.host));
  const link = `Ссылка: ${escapeHtml(event.url)}`;
  const customer = customerLines(event.customer);
  if (event.kind === 'unsupported') {
    return [`${firstToday ? '🆕' : '🛍'} Хотели магазин, которого у нас нет: <b>${store}</b>${firstToday ? ' (сегодня впервые)' : ''}`,
      customer, link, 'Можно предложить выкуп вручную. Покупателю открылась ручная форма.'].join('\n');
  }
  const title = event.kind === 'link' ? `ℹ️ Ссылка не на товар — <b>${store}</b>` : `⚠️ Импорт не удался — <b>${store}</b>`;
  const guidance = event.reason === 'product-page-required'
    ? 'Покупателю показана подсказка открыть карточку товара и скопировать ссылку.'
    : 'Покупателю открылась ручная форма.';
  return [title, customer, `Что случилось: ${escapeHtml(event.detail ?? '')}`, link, guidance].join('\n');
}

async function setting(db: MonitorDb, key: string) {
  return (await db.prepare('SELECT value FROM market_settings WHERE key=?').bind(key).first<{value: string}>())?.value;
}

/** Marks a store (or the gateway) down; true only for the request that marked it, so 🔴 goes out once. */
async function markDown(db: MonitorDb, host: string, now: number) {
  const row = await db.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO NOTHING RETURNING key')
    .bind(downKey(host), String(now), now, 'import-monitor').first<{key: string}>();
  return Boolean(row);
}

/** The store a host belongs to: us.ohpolly.com and www.ohpolly.com are one store, so are de.tommy.com and tommy.com. */
export function storeOfHost(host: string) {
  return storeFamilyRoot(host.toLowerCase().replace(/^(?:www2?|shop|m|us|usa|en)\./, ''));
}

/** Marks it up again; the time it went down, only for the request that cleared it (🟢 goes out once). A success on
 *  any host of the store clears the store's marks: Oh Polly failed on www.ohpolly.com on 20.11.2026 and kept being
 *  reported down after imports through us.ohpolly.com worked again on 22.11 and 30.11. */
async function markUp(db: MonitorDb, host: string) {
  const store = storeOfHost(host);
  const rows = (await db.prepare("SELECT key FROM market_settings WHERE key LIKE 'import-monitor:down:%'").all<{key: string}>()).results ?? [];
  let since: number | undefined;
  for (const {key} of rows) {
    const marked = key.slice(downKey('').length);
    // The gateway's own mark goes only with the gateway's probe; a store's marks with any host of that store.
    const same = marked === host || (host !== gatewayHost && marked !== gatewayHost && storeOfHost(marked) === store);
    if (!same) continue;
    const row = await db.prepare('DELETE FROM market_settings WHERE key=? RETURNING value').bind(key).first<{value: string}>();
    if (row) since = Math.min(since ?? Infinity, Number(row.value));
  }
  return since;
}

const noticeWindowMs = 30 * 60_000;
const hourMs = 60 * 60_000;
/** Customer notices an hour before the monitor goes quiet until the next hour (the 10:00 summary still counts all). */
export const noticeHourlyCap = 30;

async function bump(db: MonitorDb, key: string, expiresAt: number) {
  const row = await db.prepare('INSERT INTO market_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
    .bind(key, expiresAt).first<{count: number}>();
  return Number(row?.count ?? 1);
}

async function accountKey(userId: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('import-notice:' + userId));
  return Array.from(new Uint8Array(bytes).slice(0, 8), byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether a customer event is told now (audit, 8 December 2026: anyone could flood the owner's Telegram by repeating
 * a failing link or pasting links to made-up stores). Every attempt is still recorded and counted in the summary.
 * - A signed-in customer: one message per store, reason and account in 30 minutes (a store Atlas does not read: per
 *   day), so the owner still hears about each customer to call back.
 * - Guests, who leave no contact: one message per store and reason in 30 minutes (a store Atlas does not read: the
 *   first of the day); the next one says how many more guests met it in the previous 30 minutes.
 * - At most noticeHourlyCap such messages an hour, then one note that the rest waits for the summary.
 */
async function noticeGate(db: MonitorDb, event: ImportEvent, now: number): Promise<'held' | 'capped' | {note?: string}> {
  const who = event.customer ? 'u' + await accountKey(event.customer.userId) : 'guest';
  const daily = event.kind === 'unsupported';
  const period = daily ? tashkentDayStart(now) : Math.floor(now / noticeWindowMs);
  const key = (at: number) => `import-notice:${event.kind}:${daily ? '' : event.reason ?? ''}:${who}:${at}:${event.host}`.slice(0, 400);
  const expires = daily ? period + 2 * day : (period + 2) * noticeWindowMs;
  if (await bump(db, key(period), expires) > 1) return 'held';
  const hour = Math.floor(now / hourMs);
  const sent = await bump(db, `import-notice:hour:${hour}`, (hour + 1) * hourMs);
  if (sent > noticeHourlyCap) return sent === noticeHourlyCap + 1 ? 'capped' : 'held';
  if (event.customer || daily) return {};
  const earlier = await db.prepare('SELECT count FROM market_rate_limits WHERE key=?').bind(key(period - 1)).first<{count: number}>();
  const more = Number(earlier?.count ?? 0) - 1;
  return more > 0 ? {note: `Ещё ${more} таких же попыток гостей за прошлые 30 минут — без отдельных сообщений.`} : {};
}

/** The customer message, unless the flood gate holds it back; when the hourly cap trips, one note instead. */
async function tell(deps: MonitorDeps, event: ImportEvent, firstToday = false) {
  const gate = await noticeGate(deps.db, event, deps.now);
  if (gate === 'held') return;
  if (gate === 'capped') return deps.send(`🔇 Сообщений об импорте за час больше ${noticeHourlyCap}: остальные до конца часа — только в сводке в 10:00.`);
  await deps.send(eventMessage(event, firstToday) + (gate.note ? '\n' + gate.note : ''));
}

/** Records one live import and tells the owner what needs telling. Never throws. */
export async function recordImport(deps: MonitorDeps, event: ImportEvent) {
  const {db, send, now} = deps;
  try {
    if (event.reason === 'product-page-required') {
      // Search and QR URLs can contain user-entered or location parameters.
      const page = new URL(event.url);
      event = {...event, url: page.origin + page.pathname};
    }
    if (event.replay) {
      if (!event.quiet && event.kind !== 'ok') await tell(deps, event);
      return;
    }
    const firstToday = event.kind === 'unsupported'
      && !(await db.prepare('SELECT 1 AS found FROM market_import_outcomes WHERE host=? AND kind=? AND created_at>=?')
        .bind(event.host, 'unsupported', tashkentDayStart(now)).first());
    await db.prepare('INSERT INTO market_import_outcomes (id,host,kind,reason,detail,url,user_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), event.host, event.kind, event.reason ?? null, event.detail?.slice(0, 500) ?? null, event.url.slice(0, 2000), event.customer?.userId ?? null, now).run();
    if (Math.random() < 0.01) await db.prepare('DELETE FROM market_import_outcomes WHERE created_at<?').bind(now - keepMs).run();

    if (event.kind === 'ok') {
      const since = await markUp(db, event.host);
      if (since !== undefined) await send(`🟢 <b>${escapeHtml(storeName(event.host))}</b> снова импортируется. Не работал ${minutesText(now - since)}.`);
      return;
    }
    if (!event.quiet) await tell(deps, event, firstToday);
    if (event.kind !== 'failed') return;
    // Two failures in a row (no success between them) mark the store down.
    const last = await db.prepare("SELECT kind FROM market_import_outcomes WHERE host=? AND kind IN ('ok','failed') ORDER BY created_at DESC LIMIT 2")
      .bind(event.host).all<{kind: string}>();
    const rows = last.results ?? [];
    if (rows.length === 2 && rows.every(row => row.kind === 'failed') && await markDown(db, event.host, now)) {
      await send(`🔴 <b>${escapeHtml(storeName(event.host))}</b> не импортируется: 2 неудачи подряд.\nПоследняя: ${escapeHtml(event.detail ?? '')}\nПокупатели пока видят ручную форму.`);
    }
  } catch (error) {
    console.error('Import monitor failed', String(error).slice(0, 200));
  }
}

export type GatewayProbe = {configured: boolean; status: number; ms: number; attempts?: number};

// Only the signed gateway's JSON-only endpoint answers this empty request with 415.
// A tunnel login page, a redirect or an edge 403 must not announce recovery.
export const gatewayAlive = (probe: GatewayProbe) => probe.configured && probe.status === 415;

export async function probeGateway(endpoint: string, request = fetch): Promise<GatewayProbe> {
  if (!endpoint) return {configured: false, status: 0, ms: 0, attempts: 0};
  const started = Date.now();
  const attempt = async (attempts: number) => {
    let status = 0;
    try {
      const response = await request(endpoint, {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000)});
      status = response.status;
      await response.body?.cancel();
    } catch { /* A failed connection has no HTTP status. */ }
    return {configured: true, status, ms: Date.now() - started, attempts};
  };
  const first = await attempt(1);
  if (gatewayAlive(first)) return first;
  await new Promise(resolve => setTimeout(resolve, 1000));
  return attempt(2);
}

const recoveryKey = 'import-monitor:gateway-recovery';
const minute = 60_000;

/** One incident across intermittent tunnel failures. A duplicate job cannot confirm its own recovery. */
export async function recordGatewayProbe(deps: MonitorDeps, probe: GatewayProbe) {
  const {db, send, now} = deps;
  if (!probe.configured) return 'not-configured';
  const key = downKey(gatewayHost);
  if (!gatewayAlive(probe)) {
    await db.prepare('DELETE FROM market_settings WHERE key=?').bind(recoveryKey).run();
    if (await markDown(db, gatewayHost, now)) {
      const seen = probe.status ? `HTTP ${probe.status}` : `нет ответа за ${Math.max(1, Math.round(probe.ms / 1000))} с`;
      await send(`🔴 Шлюз импорта недоступен (${seen}).\nПроверка связи с ПК не прошла. Для части магазинов может потребоваться ручной ввод. Проверьте ПК и туннель.`);
    }
    return 'down';
  }
  const down = await setting(db, key);
  if (down === undefined) return 'up';
  // Keep the first good sample only within the normal 10-minute schedule. A missed run starts over.
  const good = await db.prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
    WHERE market_settings.updated_at < ? OR market_settings.updated_at < ?
    RETURNING key`).bind(recoveryKey, String(now), now, 'import-monitor', now - 15 * minute, Number(down)).first();
  if (good) return 'recovering';
  const cleared = await db.prepare(`DELETE FROM market_settings WHERE key=? AND value=?
    AND EXISTS (SELECT 1 FROM market_settings WHERE key=? AND updated_at BETWEEN ? AND ?)
    RETURNING value`).bind(key, down, recoveryKey, now - 15 * minute, now - 5 * minute).first();
  if (!cleared) return 'recovering';
  await db.prepare('DELETE FROM market_settings WHERE key=?').bind(recoveryKey).run();
  await send(`🟢 Шлюз импорта снова отвечает. Две успешные проверки подряд. С начала сбоя прошло ${minutesText(now - Number(down))}.`);
  return 'up';
}

/** Midnight in Tashkent (UTC+5, no daylight saving) of the day `now` falls on. */
export function tashkentDayStart(now: number) {
  return Math.floor((now + tashkentOffsetMs) / day) * day - tashkentOffsetMs;
}

const tashkentDate = (now: number) => new Date(now + tashkentOffsetMs).toISOString().slice(0, 10);

/** The 10:00 summary of yesterday (Tashkent), once a day: demand for missing stores and what failed. */
export async function sendDailyDigest(deps: MonitorDeps) {
  const {db, send, now} = deps;
  const today = tashkentDayStart(now);
  if (now - today < 10 * 60 * 60_000) return 'early';
  const date = tashkentDate(now);
  if (await setting(db, digestKey) === date) return 'sent';
  const claimed = await db.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE market_settings.value<>excluded.value RETURNING key')
    .bind(digestKey, date, now, 'import-monitor').first<{key: string}>();
  if (!claimed) return 'sent';
  const rows = (await db.prepare("SELECT host,CASE WHEN kind='quote' AND reason IS NOT 'sent' THEN 'quote-offered' ELSE kind END AS kind,COUNT(*) AS count FROM market_import_outcomes WHERE created_at>=? AND created_at<? GROUP BY 1,2")
    .bind(today - day, today).all<{host: string; kind: ImportOutcomeKind; count: number}>()).results ?? [];
  const marks = (await db.prepare("SELECT key,value FROM market_settings WHERE key LIKE 'import-monitor:down:%'").all<{key: string; value: string}>()).results ?? [];
  // A store nobody tried for a week is not known to be down: Zara was reported down for 40 days after two timeouts
  // during the 31.10.2026 server outage, while it imported fine. Its mark is lifted once and said so; the next two
  // failures in a row mark it again.
  const down: {host: string; since: number}[] = [], lifted: string[] = [];
  let recovering = false;
  for (const row of marks) {
    const host = row.key.slice(downKey('').length), since = Number(row.value);
    if (host === gatewayHost && Number(await setting(db, recoveryKey)) >= Math.max(since, now - 15 * minute)) {
      recovering = true;
      continue;
    }
    const last = host === gatewayHost || now - since < staleMarkMs ? undefined
      : await db.prepare("SELECT MAX(created_at) AS at FROM market_import_outcomes WHERE host=? AND kind<>'quote'").bind(host).first<{at: number | null}>();
    if (last && (last.at ?? 0) < now - staleMarkMs) {
      await db.prepare('DELETE FROM market_settings WHERE key=?').bind(row.key).run();
      lifted.push(host);
    } else down.push({host, since});
  }
  await send(digestMessage(tashkentDate(today - day), rows, down, now, lifted, recovering));
  return 'sent-now';
}

/** A down mark with no import attempt for this long is lifted by the daily summary (it says so once). */
export const staleMarkMs = 7 * day;

export function digestMessage(date: string, rows: {host: string; kind: ImportOutcomeKind; count: number}[], down: {host: string; since: number}[], now: number, lifted: string[] = [], recovering = false) {
  const total = (kind: ImportOutcomeKind) => rows.filter(row => row.kind === kind).reduce((sum, row) => sum + row.count, 0);
  const top = (kind: ImportOutcomeKind) => rows.filter(row => row.kind === kind).sort((a, b) => b.count - a.count)
    .slice(0, 10).map(row => `${escapeHtml(storeName(row.host))} ×${row.count}`).join(', ');
  const lines = [`📊 Импорт за ${date}`, `Загружено: ${total('ok')} · не удалось: ${total('failed')} · не та ссылка: ${total('link')}`];
  if (total('unsupported')) lines.push(`Хотели магазины, которых нет: ${top('unsupported')}`);
  if (total('unverified')) lines.push(`Прочитаны без проверки Atlas (цену подтверждает оператор): ${total('unverified')} — ${top('unverified')}`);
  if (total('failed')) lines.push(`Сбои: ${top('failed')}`);
  const offered = total('quote') + total('quote-offered');
  if (offered) lines.push(`Расчёт вручную в Telegram: предложили ${offered}, отправили ${total('quote')}${total('quote') ? ' — ' + top('quote') : ''}`);
  if (down.length) lines.push(`Сейчас не работает: ${down.map(item => `${item.host === gatewayHost ? 'шлюз' : escapeHtml(storeName(item.host))} (${minutesText(now - item.since)})`).join(', ')}`);
  if (recovering) lines.push('Шлюз ответил. Ждём повторную проверку связи.');
  if (!down.length && !recovering) lines.push('Сейчас всё работает.');
  if (lifted.length) lines.push(`Сняты старые отметки «не работает» (неделю никто не пробовал, статус неизвестен): ${lifted.map(host => escapeHtml(storeName(host))).join(', ')}`);
  return lines.join('\n');
}
