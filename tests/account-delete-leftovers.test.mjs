import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';

// Audit 8.12.2026: account deletion left the staff notes about the customer (customer_id naming the e-mail or
// phone, plus free text) and the account id on its import attempts.
test('deleting an account removes staff notes about it and the account on its import attempts', async t => {
  const h = routeHarness({});
  t.after(async () => { await h.settle(); h.db.sqlite.close(); });
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const {POST} = await h.route('app/api/account/delete/route.ts');
  const userId = 'phone:+998901234567', linked = 'email:anna@atlas.test', other = 'email:other@atlas.test', now = Date.now();
  const cookie = h.signIn({userId});
  const db = h.db.sqlite;
  db.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,'email','anna@atlas.test',?)").run(linked, userId, now);
  const note = db.prepare('INSERT INTO market_customer_notes (id,customer_id,author_id,author_email,text,created_at) VALUES (?,?,?,?,?,?)');
  note.run('n1', userId, 'email:staff@atlas.test', 'staff@atlas.test', 'Звонила, паспорт AA1234567, адрес Навои 15', now);
  note.run('n2', linked, 'email:staff@atlas.test', 'staff@atlas.test', 'Второй способ входа', now);
  note.run('n3', other, userId, '+998901234567', 'Заметка, которую этот аккаунт оставил как сотрудник', now);
  const outcome = db.prepare("INSERT INTO market_import_outcomes (id,host,kind,url,user_id,created_at) VALUES (?,'nike.com','failed','https://nike.com/x',?,?)");
  outcome.run('o1', userId, now);
  outcome.run('o2', linked, now);
  outcome.run('o3', other, now);

  const response = await h.call(POST, {method: 'POST', url: '/api/account/delete', cookie, body: {confirm: true}});
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(db.prepare('SELECT id FROM market_customer_notes ORDER BY id').all().map(row => row.id), ['n3']);
  const kept = db.prepare("SELECT author_id,author_email FROM market_customer_notes WHERE id='n3'").get();
  assert.match(kept.author_id, /^deleted:[0-9a-f]{16}$/);
  assert.equal(kept.author_email, kept.author_id);
  assert.deepEqual(db.prepare('SELECT id,user_id FROM market_import_outcomes ORDER BY id').all().map(row => [row.id, row.user_id]),
    [['o1', null], ['o2', null], ['o3', other]], 'attempts stay counted for the store, without the account');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM market_customer_notes').all()).includes('998901234567'));
});
