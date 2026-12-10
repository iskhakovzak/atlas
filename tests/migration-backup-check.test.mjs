import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectBackup,requiredTables} from '../scripts/check-migration-backup.mjs';
import {memoryD1, routeHarness} from './support/route-harness.mjs';

test('a partial backup must not be accepted as complete', () => {
  const result = inspectBackup({tables: {market_accounts: []}});
  assert.equal(result.tablesComplete, false);
  assert.ok(result.missing.includes('market_auth_sessions'));
  assert.ok(result.missing.includes('market_identity_documents'));
});

test('all required tables must be present and arrays', () => {
  const tables = Object.fromEntries(requiredTables.map(name => [name, []]));
  assert.equal(inspectBackup({tables}).tablesComplete, true);
  tables.market_accounts = null;
  assert.deepEqual(inspectBackup({tables}).invalid, ['market_accounts']);
});

test('a complete backup needs every table the migrations create', () => {
  const {sqlite} = memoryD1();
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
  sqlite.close();
  assert.deepEqual([...requiredTables].sort(), tables);
});

test('historical v1 backup validation uses the historical table list', () => {
  const newTables = requiredTables.slice(requiredTables.indexOf('market_promo_codes'));
  const tables = Object.fromEntries(requiredTables.filter(name => !newTables.includes(name)).map(name => [name, []]));
  const legacy = inspectBackup({format: 'atlas-backup-v1', tables});
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.tablesComplete, true);
  const current = inspectBackup({tables});
  assert.equal(current.tablesComplete, false);
  assert.deepEqual(current.missing, newTables);
});

const owner = {userId: 'email:owner@atlas.test', email: 'owner@atlas.test'};

test('admin export contains the accounting records and is labelled as a partial backup', async () => {
  const h = routeHarness();
  const {GET} = await h.route('app/api/backup/route.ts');
  const cookie = h.signIn(owner);
  h.db.sqlite.prepare('INSERT INTO market_vat_scenarios (month,revision,created_at,created_by,calculation) VALUES (?,?,?,?,?)')
    .run('2026-11', 1, 1, owner.userId, '{"version":1}');
  const response = await h.call(GET, {url: '/api/backup', cookie});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const text = await response.text();
  assert.equal(response.headers.get('x-atlas-checksum'), createHash('sha256').update(text).digest('hex'));
  const backup = JSON.parse(text);
  assert.equal(backup.format, 'atlas-backup-v1');
  assert.equal(backup.filesIncluded, false);
  assert.deepEqual(backup.missingAccountingTables, []);
  assert.equal(backup.tables.market_vat_scenarios[0].revision, 1);
  assert.ok(Array.isArray(backup.tables.market_ledger_entries));
  assert.ok(Array.isArray(backup.tables.market_order_finance));
  assert.equal(Object.hasOwn(backup.tables, 'market_auth_sessions'), false);
  assert.equal(inspectBackup(backup).partial, true);
  assert.equal(inspectBackup(backup).tablesComplete, false);
});

test('admin export reports absent VAT schema while carrying the existing data', async () => {
  const h = routeHarness();
  h.db.sqlite.exec('DROP TABLE market_vat_scenarios');
  const {GET} = await h.route('app/api/backup/route.ts');
  const response = await h.call(GET, {url: '/api/backup', cookie: h.signIn(owner)});
  assert.equal(response.status, 200);
  const backup = await response.json();
  assert.deepEqual(backup.missingAccountingTables, ['market_vat_scenarios']);
  assert.equal(Object.hasOwn(backup.tables, 'market_vat_scenarios'), false);
  assert.ok(Array.isArray(backup.tables.market_order_finance));
});

test('admin export carries the current catalog version only, not the retired chunk rows', async () => {
  const h = routeHarness();
  const {GET} = await h.route('app/api/backup/route.ts');
  const put = h.db.sqlite.prepare('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)');
  const live = 'catalog.chunk.' + 'a'.repeat(32) + '.0', retired = 'catalog.chunk.' + 'b'.repeat(32) + '.0';
  put.run('catalog', JSON.stringify({atlasCatalogStorage: 'atlas.catalog.chunks.v1', metadata: {}, chunks: [live], decodedBytes: 1}), 1, 'test');
  put.run(live, '{"entries":[]}', 1, 'test');
  put.run(retired, '{"entries":[]}', 1, 'test');
  put.run('pricing-note', 'kept', 1, 'test');
  const backup = await (await h.call(GET, {url: '/api/backup', cookie: h.signIn(owner)})).json();
  const keys = backup.tables.market_settings.map(row => row.key);
  assert.ok(keys.includes('catalog') && keys.includes(live) && keys.includes('pricing-note'));
  assert.equal(keys.includes(retired), false, '418 MB of retired versions on 10.12.2026');
});
