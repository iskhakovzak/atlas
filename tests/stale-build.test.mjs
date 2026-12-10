import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { earlyCatalogNavigationScript, earlyImportNavigationScript, isStaleChunkError, pageTransitionGuardScript, loadChunk, reloadForStaleBuild, rememberImportNavigation, staleBuildReloadAllowed, staleBuildReloadPauseMs, staleBuildStorageKey } from '../lib/market/stale-build.ts';

const chrome = new TypeError('Failed to fetch dynamically imported module: https://atlas.example/_next/static/chunks/product-sheet-Abc123.js');

test('stale chunk errors are recognised in every browser, other errors are not', () => {
  assert.equal(isStaleChunkError(chrome), true);
  assert.equal(isStaleChunkError(new TypeError('error loading dynamically imported module: https://atlas.example/a.js')), true);
  assert.equal(isStaleChunkError(new TypeError('Importing a module script failed.')), true);
  assert.equal(isStaleChunkError(new Error('Unable to preload CSS for /_next/static/css/sheet.css')), true);
  assert.equal(isStaleChunkError('Uncaught TypeError: Failed to fetch dynamically imported module: /x.js'), true);
  assert.equal(isStaleChunkError(new TypeError('Failed to fetch')), false);
  assert.equal(isStaleChunkError(new Error('err_12')), false);
  assert.equal(isStaleChunkError(undefined), false);
});

test('a reload is allowed once per pause, so a server outage does not loop', () => {
  const now = 1_000_000;
  assert.equal(staleBuildReloadAllowed(null, now), true);
  assert.equal(staleBuildReloadAllowed('garbage', now), true);
  assert.equal(staleBuildReloadAllowed(String(now - 5_000), now), false);
  assert.equal(staleBuildReloadAllowed(String(now - staleBuildReloadPauseMs), now), true);
  assert.equal(staleBuildReloadAllowed(String(now + 5_000), now), true);
});

function fakeWindow() {
  const store = new Map();
  const win = { reloads: 0, location: { reload() { win.reloads++; } }, sessionStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } };
  return win;
}

test('the first stale chunk reloads the page, a second one right after leaves the error visible', async (t) => {
  const win = fakeWindow();
  globalThis.window = win;
  t.after(() => { delete globalThis.window; });
  assert.equal(reloadForStaleBuild(new Error('err_12')), false);
  assert.equal(reloadForStaleBuild(chrome), true);
  assert.equal(win.reloads, 1);
  assert.ok(win.sessionStorage.getItem(staleBuildStorageKey));
  assert.equal(reloadForStaleBuild(chrome), false);
  assert.equal(win.reloads, 1);
  await assert.rejects(loadChunk(() => Promise.reject(chrome)), chrome);
  await assert.rejects(loadChunk(() => Promise.reject(new Error('boom'))), /boom/);
  assert.equal(await loadChunk(() => Promise.resolve(7)), 7);
});

test('the first document can record a native product submit before hydration', () => {
  const product = 'https://www.ebay.com/itm/123456789012?var=98765432109';
  let submit;
  const browser = { addEventListener(type, listener, capture) { if (type === 'submit' && capture) submit = listener; } };
  class Form {
    method = 'get';
    getAttribute(name) { return name === 'action' ? '/order-by-link' : null; }
  }
  const location = new URL('https://atlas.example/?lang=ru');
  runInNewContext(earlyImportNavigationScript, {
    window: browser, location, URL, HTMLFormElement: Form,
    FormData: class { get(name) { return name === 'url' ? product : 'ru'; } },
  });
  submit({ target: new Form() });
  assert.equal(browser.__atlasImportNavigation.from, location.href);
  const destination = new URL(browser.__atlasImportNavigation.to);
  assert.equal(destination.pathname, '/order-by-link');
  assert.equal(destination.searchParams.get('url'), product);
  assert.equal(destination.searchParams.get('lang'), 'ru');
});

test('stale recovery keeps the exact import destination and still allows only one recovery', (t) => {
  const win = fakeWindow();
  let assigned;
  Object.assign(win.location, {
    origin: 'https://atlas.example',
    href: 'https://atlas.example/?lang=ru',
    assign(href) { assigned = href; },
  });
  globalThis.window = win;
  t.after(() => { delete globalThis.window; });
  const destination = new URL('/order-by-link', win.location.origin);
  destination.searchParams.set('url', 'https://www.ebay.com/itm/123456789012?var=98765432109');
  destination.searchParams.set('lang', 'ru');
  rememberImportNavigation(destination);
  rememberImportNavigation(new URL(destination.pathname + destination.search, 'https://other.example'));
  assert.equal(reloadForStaleBuild(new TypeError('Importing a module script failed.')), true);
  assert.equal(assigned, destination.href);
  assert.equal(win.reloads, 0);
  assert.equal(reloadForStaleBuild(chrome), false);
});

test('a native catalog click survives Safari cancelling the old page CSS', (t) => {
  const win = fakeWindow();
  const listeners = new Map();
  win.addEventListener = (type, listener, capture) => listeners.set(type, { listener, capture });
  globalThis.window = win;
  t.after(() => { delete globalThis.window; });
  const location = new URL('https://atlas.example/catalog?lang=ru&q=running%20shoes');
  class Element {
    link = { href: location.origin + '/catalog/p/shoe?lang=ru', target: '', hasAttribute: () => false };
    closest(selector) { return selector === '.pcard a[href]' ? this.link : null; }
  }
  runInNewContext(earlyCatalogNavigationScript, { window: win, location, URL, Element });
  const { listener: click, capture } = listeners.get('click');
  assert.equal(capture, true, 'React can stop propagation at a still-hydrating boundary');
  const target = new Element();
  click({ target, button: 0, isTrusted: false });
  click({ target, button: 0, isTrusted: true, metaKey: true });
  click({ target: { closest: () => target.link }, button: 0, isTrusted: true });
  assert.equal(win.__atlasCatalogNavigation, undefined);
  click({ target, button: 0, isTrusted: true });
  listeners.get('pageshow').listener({ persisted: false });
  const css = new Error('Unable to preload CSS for /_next/static/css/shell-extras.css');
  assert.equal(reloadForStaleBuild(css), false);
  assert.equal(win.sessionStorage.getItem(staleBuildStorageKey), null);
  assert.equal(win.reloads, 0);

  listeners.get('pageshow').listener({ persisted: true });
  assert.equal(win.__atlasCatalogNavigation, undefined);
  const handled = { target, button: 0, isTrusted: true, defaultPrevented: false };
  click(handled);
  handled.defaultPrevented = true; // React opened the sheet. A truly missing asset can still recover.
  assert.equal(reloadForStaleBuild(css), true);
  assert.equal(win.reloads, 1);
});

test('a stale chunk keeps the lazy part pending while the page reloads', async (t) => {
  const win = fakeWindow();
  globalThis.window = win;
  t.after(() => { delete globalThis.window; });
  const outcome = await Promise.race([loadChunk(() => Promise.reject(chrome)).then(() => 'resolved', () => 'rejected'), new Promise((resolve) => setTimeout(() => resolve('pending'), 20))]);
  assert.equal(outcome, 'pending');
  assert.equal(win.reloads, 1);
});

test('lazy parts and the layout use the stale build guard; preloads never reload', () => {
  // The home rail is no longer lazy: it comes in the server's HTML (tests/home-speed.test.mjs).
  for (const file of ['app/product-sheet-lazy.tsx', 'app/notifications-panel.tsx', 'app/marketplace.tsx']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.match(source, /lazy\(\(\)=>loadChunk\(/, file);
    assert.doesNotMatch(source, /void load\(\)/, file);
  }
  assert.match(readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8'), /<StaleBuildReload \/>/);
});

test('an aborted page transition rejects quietly instead of as an uncaught error', async () => {
  const listeners = new Map();
  const win = { addEventListener: (type, listener) => listeners.set(type, listener) };
  runInNewContext(pageTransitionGuardScript, { window: win });
  assert.deepEqual([...listeners.keys()].sort(), ['pageswap', 'pagereveal'].sort());
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const aborted = () => Promise.reject(new Error('InvalidStateError: Transition was aborted because of invalid state. Page already revealed'));
    listeners.get('pagereveal')({ viewTransition: { ready: aborted(), finished: aborted(), updateCallbackDone: aborted() } });
    listeners.get('pageswap')({ viewTransition: null });
    listeners.get('pagereveal')({});
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', onUnhandled); }
});
