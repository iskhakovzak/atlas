import test from 'node:test';
import assert from 'node:assert/strict';
import { errorFromEvent, hydrationContext } from '../lib/market/early-errors.ts';

const doc = (classes = [], lang = 'ru', font = false) => ({
  documentElement: { classList: { contains: name => classes.includes(name) }, lang },
  querySelector: selector => (font && selector.startsWith('font') ? {} : null),
});

test('a hydration error says whether the browser translated the page or an in-app browser showed it', () => {
  assert.equal(hydrationContext(doc(['translated-ltr'], 'uz')), ' [translated lang=uz]');
  assert.equal(hydrationContext(doc([], 'ru', true), 'Mozilla/5.0 Instagram 300.0'), ' [translated lang=ru Instagram]');
  assert.equal(hydrationContext(doc([], 'ru'), 'Mozilla/5.0 Telegram-Android/11'), ' [lang=ru Telegram]');
  assert.equal(hydrationContext(undefined), '');
});

test('browser layout notices are not reported as errors', () => {
  assert.equal(errorFromEvent({ message: 'ResizeObserver loop completed with undelivered notifications.' }).message, '');
  assert.equal(errorFromEvent({ message: 'TypeError: x is undefined', filename: 'https://atlasmarket.uz/_next/a.js?v=1', lineno: 3 }).message, 'TypeError: x is undefined');
  assert.equal(errorFromEvent({ message: 'Uncaught Error: Minified React error #418; visit https://react.dev/errors/418' }).message.includes('#418'), true, 'no document in Node: the message stays as is');
});
