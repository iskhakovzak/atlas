import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {droppedIdentityDocuments} from '../lib/market/identity-documents.ts';

// Audit 8.12.2026: removing a recipient (delivery-profile-remove) or a passport (identity-clear) left the full
// series, number and PINFL in market_identity_documents.confirmed_data until the account itself was deleted.
const home = {recipient: 'Анна Каримова', phone: '+998 90 123 45 67', region: 'Ташкент', city: 'Ташкент', address: 'ул. Амира Темура, 1', postalCode: '100000', comment: ''};
const parents = {...home, recipient: 'Ольга Каримова', address: 'ул. Навои, 15'};
const passport = (recipientProfileId, number, pinfl) => ({type: 'identity-confirm', recipientProfileId, firstName: 'Тест', lastName: 'Каримова', birthDate: '1990-01-01', passportNumber: number, pinfl, nationality: 'Узбекистан'});

test('the passport ids an action dropped: removed ones only, never one that stays', () => {
  const profile = (documentId, recipientProfileId) => ({documentId, recipientProfileId});
  const before = {identityProfile: profile('ID-a', 'r1'), identityProfiles: [profile('ID-a', 'r1'), profile('ID-b', 'r2'), profile('scan-1', 'r3')]};
  assert.deepEqual(droppedIdentityDocuments(before, {identityProfiles: [profile('ID-b', 'r2')]}), ['ID-a', 'scan-1']);
  assert.deepEqual(droppedIdentityDocuments(before, before), []);
  assert.deepEqual(droppedIdentityDocuments({}, {}), []);
});

test('removing a recipient or a passport deletes its typed details from D1; a scan keeps its file but loses the text', async t => {
  const h = routeHarness({});
  t.after(async () => { await h.settle(); h.db.sqlite.close(); });
  // Nothing leaves the machine (the exchange-rate refresh runs in the background).
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const {POST} = await h.route('app/api/actions/route.ts');
  const userId = 'email:anna@atlas.test', cookie = h.signIn({userId, email: 'anna@atlas.test'});
  let revision = 0, state;
  const act = async action => {
    const response = await h.call(POST, {method: 'POST', url: '/api/actions', cookie, body: {revision, action}});
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    ({revision, state} = body);
  };
  const rows = () => h.db.sqlite.prepare('SELECT id,object_key,status,confirmed_data FROM market_identity_documents WHERE user_id=? ORDER BY id').all(userId);
  const now = Date.now();

  await act({type: 'delivery-profile-save', value: home, label: 'Дом'});
  await act({type: 'delivery-profile-save', value: parents, label: 'Родители', primary: false});
  const [anna, olga] = ['Дом', 'Родители'].map(label => state.deliveryProfiles.find(profile => profile.label === label).id);
  await act(passport(anna, 'AA1234567', '30101990123456'));
  await act(passport(olga, 'AB7654321'));
  assert.equal(rows().length, 2);
  assert.ok(rows().some(row => row.confirmed_data.includes('AA1234567') && row.confirmed_data.includes('30101990123456')));
  // Someone else's row is never touched, even when its id is named.
  h.db.sqlite.prepare("INSERT INTO market_identity_documents (id,user_id,object_key,filename,content_type,size,status,confirmed_data,created_at,updated_at) VALUES ('ID-other','email:other@atlas.test','','passport-text','text/plain',0,'confirmed','{\"passportNumber\":\"AC0000001\"}',?,?)").run(now, now);

  await act({type: 'delivery-profile-remove', id: anna});
  assert.equal(rows().length, 1, 'the removed recipient\'s passport row is gone');
  assert.ok(!JSON.stringify(rows()).includes('AA1234567') && !JSON.stringify(rows()).includes('30101990123456'));
  const olgaDocument = state.identityProfiles.find(profile => profile.recipientProfileId === olga).documentId;
  assert.equal(rows()[0].id, olgaDocument, 'the other recipient keeps hers');

  await act({type: 'identity-clear', documentId: olgaDocument});
  assert.deepEqual(rows(), []);
  await act({type: 'identity-clear', documentId: 'ID-other'});
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_identity_documents WHERE id='ID-other'").get().n, 1);

  // An older scan confirmed with typed details: the details go, the row and its file stay for "Документы" to delete.
  h.db.sqlite.prepare("INSERT INTO market_identity_documents (id,user_id,object_key,filename,content_type,size,status,confirmed_data,created_at,updated_at) VALUES ('scan-1',?,'passports/scan-1.jpg','scan.jpg','image/jpeg',1000,'uploaded',NULL,?,?)").run(userId, now, now);
  await act({...passport(olga, 'AD5555555'), documentId: 'scan-1'});
  assert.match(rows()[0].confirmed_data, /AD5555555/);
  await act({type: 'identity-clear', documentId: 'scan-1'});
  assert.deepEqual(rows().map(row => [row.id, row.object_key, row.status, row.confirmed_data]), [['scan-1', 'passports/scan-1.jpg', 'uploaded', null]]);
});
