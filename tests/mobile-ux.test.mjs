import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Phone fixes of 10.12.2026, found with a scan of every customer page at 320 px in Uzbek (the longest words).
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a narrow cart parcel puts the sum under the name, so the name is readable on a phone', () => {
  const css = source('app/cart-select.css');
  const rule = /@container cartparcel \(max-width: 439px\) \{([\s\S]*?)\n\}/.exec(css);
  assert.ok(rule, 'a container rule for narrow parcels');
  assert.match(rule[1], /grid-template-columns: 20px 64px minmax\(0, 1fr\);/);
  assert.match(rule[1], /"sel photo text" "sel photo sum"/);
  assert.match(rule[1], /\.cl-sum \{[^}]*justify-self: start/);
});

test('the product bar leaves its cart icon to the bottom menu on the narrowest phones', () => {
  assert.match(source('app/styles/link-pages.css'), /@media \(max-width: 360px\) \{\s*\.lo-sticky \.lo-cart-entry\.compact \{ display: none; \}/);
});

test('checkout item names take two lines on phones instead of one cut line', () => {
  assert.match(source('app/checkout.css'), /@media \(max-width: 600px\) \{ \.co-layout \.co-item-text b \{[^}]*white-space: normal;[^}]*-webkit-line-clamp: 2;/);
});

test('footer language links are 40 px targets on touch screens', () => {
  assert.match(source('app/footer.css'), /@media \(pointer: coarse\) \{ html:root \.home-footer-langs a:not\(\.wordmark\) \{ min-width: 40px; min-height: 40px; \} \}/);
});

test('a catalog product can be shared: the system share sheet, or its link copied', () => {
  const page = source('app/global-link-order.tsx');
  assert.match(page, /\{currentCatalogSeed && shownName && <ShareButton title=\{shownName\} path=\{productPath\(currentCatalogSeed\.id\)\} locale=\{lang\} \/>\}/);
  const button = source('app/share-button.tsx');
  // A share sheet the customer closes is not an error: nothing is shown after it.
  assert.match(button, /if \(isNative\(\) \|\| typeof navigator\.share === 'function'\) \{ await shareLink\(\{ title, url \}\); return; \}/);
  assert.match(button, /if \(await copyLink\(url\)\) toast\.success\(c\.copied\); else toast\.error\(c\.failed\);/);
  assert.match(button, /document\.execCommand\('copy'\)/, 'web views that refuse the Clipboard API still copy');
  assert.match(source('app/styles/link-pages.css'), /\.pd-name-row \.lo-share::after \{ content: ""; position: absolute; inset: -2px; \}/, '44 px to tap, as the heart');
});

test('the backdrop watermarks are outlines, so a 3.5 % decoration is never the largest contentful paint', () => {
  const backdrop = source('app/ambient-backdrop.tsx');
  assert.match(backdrop, /import \{ ARROW_PATH, ARROW_WIDTH, WORD_PATH \} from '\.\.\/scripts\/brand-mark\.mjs';/);
  assert.match(backdrop, /<symbol id="ambient-word"><path d=\{WORD_PATH\}/);
  assert.match(backdrop, /<svg key=\{n\} className=\{`ambient-mark ambient-mark-\$\{n\}`\} viewBox=\{markBox\}><use href="#ambient-word" \/><\/svg>/);
  const css = source('app/ambient.css');
  assert.doesNotMatch(css, /\.ambient-mark::before/, 'no generated text');
  assert.doesNotMatch(css, /\.ambient-mark \{[^}]*font-family/, 'no font to wait for');
});

test('words typed where a link belongs get the store and the catalog, on the home page and on the order page', () => {
  const help = source('app/words-help.tsx');
  // A page without the catalog (the home page holds only its rail) fetches it, and the search is offered on a match.
  assert.match(help, /useEffect\(\(\) => \{ if \(!catalogProducts\.length\) void loadCatalog\(\); \}, \[catalogProducts\.length, loadCatalog\]\);/);
  assert.match(help, /const search = useMemo\(\(\) => catalogSearchFor\(text, catalogProducts, locale\)/);
  assert.match(help, /const store = useMemo\(\(\) => storeNamedIn\(text, storeBrands\)/);
  const home = source('app/home-sections.tsx');
  assert.match(home, /setError\(typed\?wordsNotLink\(locale\):c\.hero\.invalid\);/);
  assert.match(home, /\{words&&<WordsHelp text=\{words\} locale=\{locale\}\/>\}/);
  const order = source('app/global-link-order.tsx');
  assert.match(order, /setLinkError\(typed && !looksLikeLink\(typed\) \? wordsNotLink\(lang\) : invalidLinkText\)/);
  assert.match(order, /linkError === wordsNotLink\(lang\) && <WordsHelp text=\{url\.trim\(\)\} locale=\{lang\} \/>/);
  // The bottom bar's link sheet too; the catalog link closes the sheet.
  const sheet = source('app/link-sheet.tsx');
  assert.match(sheet, /setError\(typed\?wordsNotLink\(locale\):c\.invalid\);setWords\(typed\?raw:''\);/);
  assert.match(sheet, /\{words&&<WordsHelp text=\{words\} locale=\{locale\} onLeave=\{leave\}\/>\}/);
  assert.match(help, /href=\{'\/catalog\?q=' \+ encodeURIComponent\(search\)\} onClick=\{onLeave\}/);
  assert.match(source('app/link-inputs.css'), /\.words-help \.btn \{[^}]*min-height: 44px/);
});

test('back closes an open sheet; a page opened from the sheet takes its history entry without the mark', async () => {
  const writes = [];
  globalThis.window = { history: { state: { atlasSheet: true, __vinext_scrollY: 120 }, replaceState(state) { writes.push(state); this.state = state; } } };
  try {
    const { leaveSheetEntry } = await import('../components/use-back-to-close.ts');
    assert.equal(leaveSheetEntry(), true, 'inside a sheet: replace the entry');
    assert.deepEqual(writes.at(-1), { __vinext_scrollY: 120 }, 'the mark comes off, the router state stays');
    assert.equal(leaveSheetEntry(), false, 'no sheet entry: a plain push');
  } finally { delete globalThis.window; }
  // The four sheets of a phone: the link sheet, notifications, the catalog filters and a product opened from the home rail.
  assert.match(source('app/link-sheet.tsx'), /useBackToClose\(open,\(\)=>change\(false\)\);/);
  assert.match(source('app/link-sheet.tsx'), /const replace=leaveSheetEntry\(\);[\s\S]*if\(replace\)router\.replace\(href\);else router\.push\(href\);/);
  assert.match(source('app/notifications-sheet.tsx'), /useBackToClose\(open,close\);/);
  assert.match(source('app/catalog-view.tsx'), /useBackToClose\(draftFilters !== null, \(\) => setDraftFilters\(null\)\);/);
  assert.match(source('app/home-catalog.tsx'), /useBackToClose\(selected!==null,\(\)=>setSelected\(null\)\);/);
  // Every site link inside a sheet replaces the sheet's entry instead of pushing after it.
  assert.match(source('components/site-link.tsx'), /if \(leaveSheetEntry\(\)\) router\.replace\(href\); else router\.push\(href\);/);
  const hook = source('components/use-back-to-close.ts');
  assert.match(hook, /__vinext_scrollY: window\.scrollY/, 'the scroll is kept in the entry the router comes back to');
  assert.match(hook, /window\.setTimeout\(\(\) => \{/, 'pushed a tick later: no stray entry from a development double mount');
});

test('checkout on a phone: the keyboard key reads Next and walks name, phone, street, postcode; the last puts it away', () => {
  const view = source('app/checkout-view.tsx');
  assert.match(view, /const enterTo = \(next: string \| null\) => \(event: KeyboardEvent<HTMLInputElement>\) => \{\s*if \(event\.key !== "Enter" \|\| event\.nativeEvent\.isComposing\) return;/);
  assert.match(view, /<input id=\{fieldIds\.recipient\} enterKeyHint="next" onKeyDown=\{enterTo\(fieldIds\.phone\)\}/);
  assert.match(view, /<UzPhoneInput id=\{fieldIds\.phone\} enterKeyHint="next" onKeyDown=\{enterTo\(fieldIds\.address\)\}/);
  assert.match(view, /<input id=\{fieldIds\.address\} enterKeyHint="next" onKeyDown=\{enterTo\(fieldIds\.postal\)\}/);
  assert.match(view, /<input id=\{fieldIds\.postal\} enterKeyHint="done" onKeyDown=\{enterTo\(null\)\}/);
  assert.match(view, /<input id=\{fieldIds\.savedPostal\} enterKeyHint="done" onKeyDown=\{enterTo\(null\)\}/);
  // The phone field hands its keys on after its own (Backspace across the spaces).
  assert.match(source('app/phone-input.tsx'), /onKeyDown\?\.\(event\);/);
});

test('waiting photos and the action dot animate on the compositor, so a page goes idle once it has loaded', () => {
  const motion = source('app/motion.css');
  // A lazy photo far along the home rail waits until it is scrolled to: its shimmer ran on the main thread all that time.
  assert.match(motion, /:has\(> img\.product-img\[data-fade\]\)::after \{[^}]*transform: translate3d\(-100%, 0, 0\); animation: atlas-photo-wait 1\.4s linear infinite;/);
  assert.match(motion, /@keyframes atlas-photo-wait \{ from \{ transform: translate3d\(-100%, 0, 0\); \} to \{ transform: translate3d\(100%, 0, 0\); \} \}/);
  assert.doesNotMatch(motion, /atlas-photo-wait[^}]*background-position/);
  assert.match(source('app/experience.css'), /@keyframes atlas-status-pulse\{0%,100%\{transform:scale\(1\)\}50%\{transform:scale\(\.7\)\}\}/);
});

test('the stores search answers each letter at once: the 226 stores are filtered from a deferred query and memoized grids', () => {
  const page = source('app/stores-directory.tsx');
  assert.match(page, /const search = normalizeSearch\(useDeferredValue\(query\)\);/);
  // Each store's searchable text is normalized once per language, not on every letter.
  assert.match(page, /const searchTexts = useMemo\(\(\) => new Map\(storeBrands\.map\(\(brand\) => \[brand\.key, normalizeSearch\(/);
  assert.match(page, /const list = useMemo\(\(\) => searched\.filter\(/);
  assert.match(page, /const groups = useMemo\(\(\) => storeFocusOrder\.map\(/);
  assert.match(page, /const StoreGrid = memo\(function StoreGrid\(/);
  // The field itself keeps the immediate value.
  assert.match(page, /<input ref=\{searchField\} type="search" aria-label=\{c\.search\} value=\{query\}/);
});
