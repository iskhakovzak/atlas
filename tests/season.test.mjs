import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newYearReach, seasonArrival, seasonAt, seasonDay, seasonGiftBudget, seasonGiftLinks, seasonRange } from '../lib/market/season.ts';
import { readCatalogQuery } from '../lib/market/catalog-query.ts';

// The season as the tests compare it: without the moment it was read (that is the input).
const at = (iso) => { const season = seasonAt(Date.parse(iso)); if (!season) return season; const { at: read, ...rest } = season; assert.equal(read, Date.parse(iso)); return rest; };
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the New Year season runs from 10 December to 14 January in Tashkent time and ends by itself', () => {
  assert.equal(at('2026-12-09T18:59:59Z'), null, '23:59 on 9 December in Tashkent');
  assert.deepEqual(at('2026-12-09T19:00:00Z'), { kind: 'new-year', year: 2027, before: true, afterChristmas: false });
  assert.deepEqual(at('2026-12-25T18:59:59Z'), { kind: 'new-year', year: 2027, before: true, afterChristmas: false }, 'gifts until 25 December');
  assert.deepEqual(at('2026-12-25T19:00:00Z'), { kind: 'new-year', year: 2027, before: true, afterChristmas: true }, 'after-Christmas sales from 26 December in Tashkent');
  assert.deepEqual(at('2026-12-31T18:59:59Z'), { kind: 'new-year', year: 2027, before: true, afterChristmas: true }, 'still «С наступающим» at 23:59 on 31 December');
  assert.deepEqual(at('2026-12-31T19:00:00Z'), { kind: 'new-year', year: 2027, before: false, afterChristmas: true }, 'midnight in Tashkent, 19:00 UTC');
  assert.deepEqual(at('2027-01-14T18:59:59Z'), { kind: 'new-year', year: 2027, before: false, afterChristmas: true });
  assert.equal(at('2027-01-14T19:00:00Z'), null);
  assert.equal(at('2027-07-01T12:00:00Z'), null);
  assert.deepEqual(at('2027-12-20T12:00:00Z'), { kind: 'new-year', year: 2028, before: true, afterChristmas: false }, 'and comes back next winter');
});

test('the gift card says honestly whether an order placed today arrives by New Year (owner, 15.12.2026)', () => {
  // Express from the US, 5–9 business days from the warehouse, after 4–8 days of the store's own leg.
  const express = [5, 9];
  const early = seasonArrival(Date.parse('2026-12-01T09:00:00Z'), express);
  assert.equal(newYearReach(early, 2027), 'yes');
  const today = seasonArrival(Date.parse('2026-12-15T09:00:00Z'), express);
  assert.equal(seasonRange(today, 'ru'), '25 декабря – 5 января');
  assert.equal(seasonRange(today, 'uz'), '25-dekabr – 5-yanvar');
  assert.equal(seasonRange(today, 'en'), 'December 25 – January 5');
  assert.equal(newYearReach(today, 2027), 'maybe');
  const late = seasonArrival(Date.parse('2026-12-24T09:00:00Z'), express);
  assert.equal(newYearReach(late, 2027), 'no');
  assert.ok(late[0] <= late[1]);
  // Weekends are skipped: 5 business days after Saturday 19 December end on Friday 25 December.
  assert.equal(seasonDay(seasonArrival(Date.parse('2026-12-15T09:00:00Z'), [5, 5])[0], 'ru'), '25 декабря');
  const card = source('app/season-greeting.tsx');
  assert.doesNotMatch(card, /Заказывайте подарки заранее/, 'no call to order gifts that cannot arrive in time');
  assert.match(card, /newYearReach\(arrival, season\.year\)/);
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
