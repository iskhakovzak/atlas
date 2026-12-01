/**
 * Merchant request engines for the egress proxy.
 *
 * `fetch` is Node's own client. `impersonate` sends the same request with a
 * real Chrome TLS/HTTP2 fingerprint (the optional `impit` package); several bot
 * walls answer 403 to Node's fingerprint but serve the page to Chrome's. In
 * `auto` mode the proxy tries the engine that last worked for the host first and
 * moves on only when the answer is a wall. No engine solves a CAPTCHA: a page
 * that still asks for one is returned as-is and the importer falls back to
 * manual entry. `browser` (browser-engine.mjs) opens the page in the gateway
 * machine's own Chrome and exists only on a desktop gateway.
 */

const maxResponseBytes = 6_000_000;
const preferenceTtlMs = 6 * 60 * 60 * 1000;
// Cheapest first: `browser` (the installed Chrome, browser-engine.mjs) only where the others meet a wall.
export const engineNames = ['fetch', 'impersonate', 'browser'];
// The importer's Chrome identity would contradict the impersonated TLS fingerprint.
const impersonatedHeaders = new Set(['user-agent', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']);

// Akamai's sensor-only interstitial: HTTP 200, a few KB, its challenge container or one obfuscated
// same-site script (`/a/b/c/d?v=<uuid>`) and no product. Real product pages are far larger.
const akamaiInterstitial = /sec-if-cpt|_sec\/cp_challenge|sec-container|<script\b[^>]*\bsrc=["']\/(?:[\w-]+\/){3,}[\w-]+\?v=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}["']/i;

export async function readUpstream(response, limit = maxResponseBytes) {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw Object.assign(new Error('response_limit'), {status: 502}); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

/**
 * Names the wall a merchant answered with, or `undefined` for a usable answer.
 * Coarse on purpose: the Site importer runs its own, stricter checks afterwards.
 */
export function blockedSignal(status, location, contentType, bytes) {
  if ([401, 403, 407, 418, 429].includes(status)) return `http-${status}`;
  if (status >= 300 && status < 400) {
    try { if (/\/(?:blocked|captcha|challenge|denied|access-denied)\b/i.test(new URL(location ?? '', 'https://merchant.invalid/').pathname)) return 'redirect-wall'; } catch { /* a malformed Location is the importer's to reject */ }
    return undefined;
  }
  if (!/html/i.test(contentType ?? '')) return undefined;
  const head = bytes.subarray(0, 120_000).toString('utf8');
  if (/"@type"\s*:\s*"Product"/i.test(head)) return undefined;
  if (/bm-verify|_sec\/verify|ak_bmsc_challenge|<title>\s*Access Denied\s*<\/title>/i.test(head)) return 'akamai';
  if (bytes.length < 12_000 && akamaiInterstitial.test(head)) return 'akamai';
  // Walmart serves its real product pages with PerimeterX's config on them: only the captcha, or those markers on a small page, are a wall.
  if (/px-captcha/i.test(head) || bytes.length < 60_000 && /_pxhd|window\._pxUuid|PerimeterX/i.test(head)) return 'perimeterx';
  if (/cf-chl|cf_chl_opt|<title>\s*Just a moment/i.test(head)) return 'cloudflare';
  if (/geo\.captcha-delivery\.com|dd\.captcha|datadome/i.test(head)) return 'datadome';
  // Amazon's "continue shopping" page (amazon.de, 30.11.2026): a few KB with one button to its validateCaptcha form.
  if (bytes.length < 20_000 && /action=["']\/errors(?:_page)?\/validateCaptcha["']/i.test(head)) return 'amazon-interstitial';
  const visible = head.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ');
  if (/verify (?:that )?you are (?:a )?human|pardon our interruption|robot check|press (?:and|&) hold/i.test(visible)) return 'captcha';
  return undefined;
}

/**
 * Remembers, per host, the engine whose last answer was not a wall. In memory only. `hints` (host → engine, from
 * importer-engine-hints.json) is the starting engine for a host nothing is remembered about yet, so a restarted proxy
 * does not spend its first turns on a wall it already knows; a hint for an engine this proxy lacks is ignored.
 */
export function createEnginePlanner(available, now = Date.now, hints = {}) {
  const preferred = new Map();
  const first = engine => [engine, ...available.filter(name => name !== engine)];
  return {
    order(host) {
      const remembered = preferred.get(host);
      if (remembered && remembered.until > now() && available.includes(remembered.engine)) return first(remembered.engine);
      const hint = Object.hasOwn(hints, host) ? hints[host] : undefined;
      if (hint && available.includes(hint)) return first(hint);
      return [...available];
    },
    succeeded(host, engine) {
      if (preferred.size > 2000) preferred.clear();
      preferred.set(host, {engine, until: now() + preferenceTtlMs});
    },
  };
}

/** Loads the optional Chrome-fingerprint client; the proxy keeps working without it. */
export async function loadImpersonator() {
  let Impit;
  try { ({Impit} = await import('impit')); } catch { return undefined; }
  const client = new Impit({browser: 'chrome', followRedirects: false});
  return (target, {method, headers, body, signal}) => client.fetch(target.href, {
    method,
    headers: Object.fromEntries(Object.entries(headers).filter(([name]) => !impersonatedHeaders.has(name))),
    redirect: 'manual',
    signal,
    ...(body !== undefined ? {body} : {}),
  });
}

/**
 * A fetch-compatible function running the engines in-process, for local merchant
 * checks (`npm run importer:check -- --engines`) without the VM. Egress is this
 * machine's own address, not the New York proxy.
 */
export async function createLocalEngineFetch({mode = 'auto', browser} = {}) {
  const impersonator = await loadImpersonator();
  const engines = {fetch, ...(impersonator ? {impersonate: impersonator} : {}), ...(browser ? {browser} : {})};
  const planner = createEnginePlanner(engineNames.filter(name => engines[name]));
  return async (input, init = {}) => {
    const target = new URL(input instanceof URL ? input.href : String(input));
    const headers = Object.fromEntries([...new Headers(init.headers)].map(([name, value]) => [name.toLowerCase(), value]));
    const method = String(init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : undefined;
    const result = await fetchWithEngines({target, method, headers, body, mode, engines, planner, signal: init.signal ?? undefined});
    const responseHeaders = new Headers({'x-atlas-engine': result.engine, 'x-atlas-attempts': result.attempts.join(' ')});
    if (result.contentType) responseHeaders.set('content-type', result.contentType);
    if (result.location) responseHeaders.set('location', result.location);
    for (const cookie of result.setCookie) responseHeaders.append('set-cookie', cookie);
    return new Response(result.bytes.length && result.status !== 204 && result.status !== 304 ? result.bytes : null, {status: result.status, headers: responseHeaders});
  };
}

/** One engine's answer for fetchWithEngines and the race: the bytes, its wall verdict and the attempt line. */
async function runEngine(engine, {target, method, headers, body, engines, budgetUntil, signal}) {
  const timeout = AbortSignal.timeout(Math.max(budgetUntil - Date.now(), 1000));
  const upstream = await engines[engine](target, {method, headers, body, redirect: 'manual', deadline: Math.max(budgetUntil, Date.now() + 1000), signal: signal ? AbortSignal.any([signal, timeout]) : timeout});
  const bytes = await readUpstream(upstream);
  const contentType = upstream.headers.get('content-type') ?? undefined;
  const location = upstream.headers.get('location') ?? undefined;
  const wall = blockedSignal(upstream.status, location, contentType, bytes);
  const setCookie = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
  return {result: {engine, status: upstream.status, contentType, location, setCookie, bytes}, wall, line: `${engine}:${upstream.status}${wall ? ':' + wall : ''}`};
}

/** fetch, then impersonate in parallel once fetch is slow; the first clean answer wins. */
async function raceFirstTwo({target, method, headers, body, engines, deadline, deadlineMs, signal, clock, attempts}) {
  const hedgeMs = Math.min(1500, Math.max(800, Math.round(deadlineMs * 0.4)));
  const controllers = [new AbortController(), new AbortController()];
  const link = index => signal ? AbortSignal.any([signal, controllers[index].signal]) : controllers[index].signal;
  const names = ['fetch', 'impersonate'], lines = [], settled = [];
  let started = 1, best;
  const run = (engine, index) => runEngine(engine, {target, method, headers, body, engines, budgetUntil: deadline, signal: link(index)})
    .then(answer => ({index, answer}), error => ({index, error}));
  return await new Promise(resolve => {
    let done = false;
    // Attempts in engine order; an engine cancelled because the other one won reads as a timeout.
    const finish = value => { if (done) return; done = true; clearTimeout(hedge); for (const controller of controllers) controller.abort(); for (let i = 0; i < started; i++) attempts.push(lines[i] ?? `${names[i]}:timeout`); resolve(value); };
    const take = ({index, answer, error}) => {
      settled[index] = true;
      if (answer) {
        lines[index] = answer.line;
        if (!answer.wall) return finish({result: answer.result});
        best = answer; // the latest walled answer, as the sequential ladder returns
        // fetch hit a wall before the race began: impersonate starts at once.
        if (index === 0 && started === 1) { started = 2; clearTimeout(hedge); run('impersonate', 1).then(take); return; }
      } else lines[index] = `${names[index]}:${error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'error'}`;
      if (index === 0 && started === 1 && !answer) { started = 2; clearTimeout(hedge); run('impersonate', 1).then(take); return; }
      if (settled.filter(Boolean).length >= started) finish(best ? {result: best.result, wall: best.wall} : {failure: error ?? new Error('no_engine_answered')});
    };
    const hedge = setTimeout(() => { if (done || started === 2 || deadline - clock() < 1000) return; started = 2; run('impersonate', 1).then(take); }, hedgeMs);
    run('fetch', 0).then(take);
  });
}

/**
 * One merchant request through the planned engines, inside a single deadline.
 * Cookies and POSTs (the Amazon delivery-location flow) stay on the engine they
 * were built for; only anonymous GETs escalate.
 */
export async function fetchWithEngines({target, method, headers, body, mode, engines, planner, signal, deadlineMs = 13_000, clock = Date.now}) {
  const available = engineNames.filter(name => engines[name]);
  const escalates = mode === 'auto' && method === 'GET' && !headers.cookie;
  const plan = mode === 'auto' ? (escalates ? planner.order(target.hostname) : ['fetch']) : [mode];
  if (!plan.length || plan.some(name => !available.includes(name))) throw Object.assign(new Error('engine_unavailable'), {status: 400});
  const deadline = clock() + deadlineMs, attempts = [];
  let result, failure, lastWall, browserFailed = false;
  // A race of the first two server engines: when plain fetch has not answered within ~1.2-1.5 s, impersonate starts too
  // and the first clean answer wins (the other is cancelled). Without it a stalled fetch kept a 3 s attempt to itself and
  // impersonate never ran. Chrome is never doubled; requests with cookies or a body stay on one engine.
  if (escalates && plan[0] === 'fetch' && plan[1] === 'impersonate') {
    const raced = await raceFirstTwo({target, method, headers, body, engines, deadline, deadlineMs, signal, clock, attempts});
    if (raced.result && !raced.wall) { planner.succeeded(target.hostname, raced.result.engine); return {...raced.result, attempts}; }
    result = raced.result; failure = raced.failure;
    plan.splice(0, 2);
  }
  for (const [index, engine] of plan.entries()) {
    const remaining = deadline - clock();
    if (signal?.aborted || attempts.length && remaining < 1500) break;
    // A merchant that stalls one engine (Best Buy holds Node's connection open) must not starve the next.
    // A short deadline that leaves the next engine under 1.5 s anyway, or Chrome (it needs the time), gets all of it.
    const split = index < plan.length - 1 && engine !== 'browser' && deadlineMs - Math.round(deadlineMs * 0.6) >= 1500;
    const budget = split ? Math.min(remaining, Math.round(deadlineMs * 0.6)) : remaining;
    const timeout = AbortSignal.timeout(Math.max(budget, 1000));
    try {
      const upstream = await engines[engine](target, {method, headers, body, redirect: 'manual', deadline: clock() + Math.max(budget, 1000), signal: signal ? AbortSignal.any([signal, timeout]) : timeout});
      const bytes = await readUpstream(upstream);
      const contentType = upstream.headers.get('content-type') ?? undefined;
      const location = upstream.headers.get('location') ?? undefined;
      const wall = blockedSignal(upstream.status, location, contentType, bytes);
      const setCookie = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
      result = {engine, status: upstream.status, contentType, location, setCookie, bytes};
      attempts.push(`${engine}:${upstream.status}${wall ? ':' + wall : ''}`);
      lastWall = wall;
      if (!wall) { if (escalates) planner.succeeded(target.hostname, engine); break; }
    } catch (error) {
      failure = error;
      if (index === 0 && engine === 'browser' && mode === 'auto') browserFailed = true;
      attempts.push(`${engine}:${error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'error'}`);
    }
  }
  // A walled answer from the race is still returned when no later engine did better.
  if (!result && failure === undefined && attempts.length === 0) failure = new Error('no_engine_answered');
  // The caller still learns what each engine ran into (timeouts, refused connections).
  if (!result) throw Object.assign(failure ?? new Error('no_engine_answered'), {attempts});
  // A store that starts on Chrome (its hint or memory) whose Chrome failed (closed, restarting, 30.11.2026): the wall
  // fetch then met is the one it is known for, not the store's answer to this request. The failure goes back (502/504),
  // so the importer retries once — on a Chrome started again — instead of telling the customer the store blocked it.
  if (browserFailed && lastWall) throw Object.assign(failure ?? new Error('browser_failed'), {attempts});
  return {...result, attempts};
}
