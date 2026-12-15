import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutDepartment, departmentInName, departmentLabel } from '../lib/market/product-name.ts';

test('the department word leaves the shown title, after the brand or at the start', () => {
  assert.equal(withoutDepartment('adidas men Core Provisional Pants', 'adidas'), 'adidas Core Provisional Pants');
  assert.equal(withoutDepartment('adidas women Swift Run 1.0 Shoes', 'adidas'), 'adidas Swift Run 1.0 Shoes');
  assert.equal(withoutDepartment("Women's Ultraboost 22"), 'Ultraboost 22');
  assert.equal(withoutDepartment('adidas Originals Trefoil Hoodie', 'adidas'), 'adidas Originals Trefoil Hoodie');
  assert.equal(withoutDepartment('Menorca Sandals'), 'Menorca Sandals', 'only a whole word');
  assert.equal(withoutDepartment('adidas men', 'adidas'), 'adidas men', 'a title is never emptied');
});

test('the label comes from the facets first, else from the title', () => {
  assert.equal(departmentInName('adidas men Core Pants', 'adidas'), 'men');
  assert.equal(departmentInName('Kids Superstar'), 'kids');
  assert.equal(departmentLabel({ name: 'adidas men Core Pants', brand: 'adidas' }, 'ru'), 'Мужское');
  assert.equal(departmentLabel({ name: 'Core Pants', facets: { department: 'women' } }, 'uz'), 'Ayollar uchun');
  assert.equal(departmentLabel({ name: 'Anker Charger' }, 'en'), '');
});

// The card says what the item is and for whom in the shopper's language (15.12.2026): the stores' titles are English.
test('the kind label names the item and who it is for, without grammar to get wrong', async () => {
  const { kindLabel } = await import('../lib/market/product-name.ts');
  const socks = { name: 'adidas men M C CUSHIONED 3 3-PACK QUARTER', brand: 'adidas', facets: { department: 'men', type: 'socks' } };
  assert.equal(kindLabel(socks, 'ru'), 'Носки для мужчин');
  assert.equal(kindLabel(socks, 'uz'), 'Erkaklar uchun paypoq');
  assert.equal(kindLabel(socks, 'en'), 'Socks for men');
  assert.equal(kindLabel({ name: 'Run Jacket', facets: { department: 'women', type: 'jackets' } }, 'ru'), 'Куртка для женщин');
  assert.equal(kindLabel({ name: 'Samba OG', facets: { department: 'unisex', type: 'sneakers' } }, 'ru'), 'Кроссовки унисекс');
  // The department read from the title when the facets do not say it; the noun alone without one.
  assert.equal(kindLabel({ name: "Women's Swift Run", facets: { type: 'sneakers' } }, 'ru'), 'Кроссовки для женщин');
  assert.equal(kindLabel({ name: 'Classic Backpack', facets: { type: 'backpacks' } }, 'uz'), 'Ryukzak');
  // No known clothing type: the old department label, or nothing for a phone.
  assert.equal(kindLabel({ name: 'adidas men Core Pants', brand: 'adidas' }, 'ru'), 'Мужское');
  assert.equal(kindLabel({ name: 'iPhone 16', facets: { type: 'smartphones' } }, 'ru'), '');
});
