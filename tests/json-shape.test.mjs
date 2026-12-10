import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { jsonShapeAllowed, jsonShapeLimits } from '../lib/market/json-shape.ts';

test('real request bodies pass the shape guard', () => {
  assert.equal(jsonShapeAllowed(null), true);
  assert.equal(jsonShapeAllowed({ action: { type: 'cart-add-many', items: Array.from({ length: 20 }, (_, index) => ({ product: { id: `p${index}`, images: Array(40).fill('https://example.com/a.jpg'), options: Array(250).fill({ name: 'Size', value: 'M' }) }, variant: 'M', quantity: 1 })) }, revision: 3 }), true);
  assert.equal(jsonShapeAllowed({ urls: Array(500).fill('https://www.amazon.com/dp/B000000000') }), true, 'the catalog batch of 500 links');
});

test('a body built to make the validator allocate millions of issues is refused', () => {
  assert.equal(jsonShapeAllowed({ action: { type: 'cart-add-many', items: Array(jsonShapeLimits.arrayItems + 1).fill(0) } }), false, 'one oversized array');
  const wide = Array.from({ length: 30 }, () => Array.from({ length: 1_500 }, () => ({})));
  assert.equal(jsonShapeAllowed(wide), false, 'many arrays under the item limit still exceed the node limit');
  let deep = {};
  for (let level = 0; level < jsonShapeLimits.depth + 2; level++) deep = { next: deep };
  assert.equal(jsonShapeAllowed(deep), false, 'nesting');
  // Bodies of 1 MB of empty objects: 3 bytes each.
  assert.equal(jsonShapeAllowed(JSON.parse(`[${Array(300_000).fill('{}').join(',')}]`)), false);
});

test('every JSON body read by the API goes through the guard', () => {
  const server = readFileSync(new URL('../lib/market/server.ts', import.meta.url), 'utf8');
  assert.match(server, /if\(!jsonShapeAllowed\(value\)\)throw new HttpError\(413, 'err_8'\)/);
  const apple = readFileSync(new URL('../lib/auth/server.ts', import.meta.url), 'utf8');
  assert.match(apple, /const form=await cappedForm\(request,APPLE_FORM_MAX_BYTES\)/, 'the public Apple callback reads a capped body');
  assert.doesNotMatch(apple, /request\.formData\(\)/);
});
