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
