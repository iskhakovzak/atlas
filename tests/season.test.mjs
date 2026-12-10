import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seasonAt, seasonGiftBudget, seasonGiftLinks } from '../lib/market/season.ts';
import { readCatalogQuery } from '../lib/market/catalog-query.ts';

const at = (iso) => seasonAt(Date.parse(iso));
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the New Year season runs from 10 December to 14 January in Tashkent time and ends by itself', () => {
  assert.equal(at('2026-12-09T18:59:59Z'), null, '23:59 on 9 December in Tashkent');
  assert.deepEqual(at('2026-12-09T19:00:00Z'), { kind: 'new-year', year: 2027, before: true });
  assert.deepEqual(at('2026-12-31T18:59:59Z'), { kind: 'new-year', year: 2027, before: true }, 'still «С наступающим» at 23:59 on 31 December');
  assert.deepEqual(at('2026-12-31T19:00:00Z'), { kind: 'new-year', year: 2027, before: false }, 'midnight in Tashkent, 19:00 UTC');
  assert.deepEqual(at('2027-01-14T18:59:59Z'), { kind: 'new-year', year: 2027, before: false });
  assert.equal(at('2027-01-14T19:00:00Z'), null);
  assert.equal(at('2027-07-01T12:00:00Z'), null);
  assert.deepEqual(at('2027-12-20T12:00:00Z'), { kind: 'new-year', year: 2028, before: true }, 'and comes back next winter');
});

test('the gift card opens catalog filters that exist', () => {
  const budget = readCatalogQuery(seasonGiftLinks.budget.split('?')[1]);
  assert.equal(budget.priceMax, seasonGiftBudget);
  assert.equal(budget.priceMin, 0);
  const deals = readCatalogQuery(seasonGiftLinks.deals.split('?')[1]);
  assert.equal(deals.discount, 30);
  assert.equal(deals.sort, 'discount');
});

test('the season is read once on the server, so the first render and hydration match', () => {
  const layout = source('app/layout.tsx');
  assert.match(layout, /const season = seasonAt\(\);/);
  assert.match(layout, /data-season=\{season\?\.kind\}/);
  assert.match(layout, /<SeasonProvider value=\{season\}>/);
  for (const path of ['app/season-greeting.tsx', 'app/season-context.tsx']) {
    assert.doesNotMatch(source(path), /Date\.now\(|new Date\(/, `${path} draws only what the server read`);
  }
});

test('the decorations leave staff screens alone and stand still under reduced motion', () => {
  const ambient = source('app/ambient.css');
  const lights = ambient.slice(ambient.indexOf('New Year season'));
  assert.match(lights, /:not\(\[data-view="admin"\], \[data-view="operations"\], \[data-view="analytics"\]\) \.site-header::before/);
  assert.match(lights, /prefers-reduced-motion: reduce\)[^{]*\{[^}]*site-header::before[^}]*animation: none/);
  const home = source('app/styles/home-only.css');
  const snow = home.slice(home.indexOf('New Year season'));
  assert.match(snow, /prefers-reduced-motion: reduce\)[^{]*\{[^}]*season-snow::before[^}]*animation: none/);
  assert.match(snow, /\.season-snow \{[^}]*pointer-events: none/);
});
