import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {routeHarness} from './support/route-harness.mjs';
import {count, loopbackOrigin, publicHost, runtimeSecret, signedInternalRequest} from '../scripts/vps-internal-job.mjs';
import {catalogRefreshPath, catalogStockPath, importMonitorPath, isAuthorizedCatalogRefresh} from '../lib/market/catalog-refresh-auth.ts';
import {tariff} from '../lib/market/domain.ts';

// VPS timers that call the site from inside atlas-web (8 December 2026): hourly catalog refresh, import monitor.
const root = new URL('../', import.meta.url);
const owner = {userId: 'email:owner@atlas.test', email: 'owner@atlas.test'};

test('a job secret comes from the environment or the mounted runtime configuration, never empty', t => {
  assert.equal(runtimeSecret('ATLAS_IMPORT_MONITOR_SECRET', {ATLAS_IMPORT_MONITOR_SECRET: 'direct'}), 'direct');
  const directory = mkdtempSync(path.join(tmpdir(), 'atlas-job-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const file = path.join(directory, 'environment.json');
  writeFileSync(file, JSON.stringify({ATLAS_IMPORT_MONITOR_SECRET: 'from-file', ATLAS_CATALOG_REFRESH_SECRET: ' '}));
  assert.equal(runtimeSecret('ATLAS_IMPORT_MONITOR_SECRET', {ATLAS_ENV_FILE: file}), 'from-file');
  assert.throws(() => runtimeSecret('ATLAS_CATALOG_REFRESH_SECRET', {ATLAS_ENV_FILE: file}), /missing_secret/);
  assert.throws(() => runtimeSecret('ATLAS_IMPORT_MONITOR_SECRET', {}), /missing_secret/);
  assert.equal(count(3), 3);
  assert.equal(count(-1), 0);
  assert.equal(count('7'), 0);
});

test('signed loopback calls are bound to their path and ask as the public site only when told to', async () => {
  let seen;
  const fetcher = async (url, init) => { seen = new Request(url, init); return new Response('{}'); };
  await signedInternalRequest(importMonitorPath, 'monitor-secret', {fetcher, publicSite: true});
  assert.equal(seen.url, loopbackOrigin + importMonitorPath);
  assert.equal(seen.redirect, 'error');
  assert.equal(seen.headers.get('x-forwarded-host'), publicHost);
  assert.equal(seen.headers.get('x-forwarded-proto'), 'https');
  assert.equal(await isAuthorizedCatalogRefresh(seen, 'monitor-secret', Date.now(), importMonitorPath), true);
  assert.equal(await isAuthorizedCatalogRefresh(seen, 'other', Date.now(), importMonitorPath), false);
  const moved = new Request(loopbackOrigin + catalogRefreshPath, {method: 'POST', headers: seen.headers});
  assert.equal(await isAuthorizedCatalogRefresh(moved, 'monitor-secret', Date.now(), catalogRefreshPath), false, 'the signature is bound to the monitor path');
  await signedInternalRequest(catalogRefreshPath, 'refresh-secret', {fetcher});
  assert.equal(seen.headers.get('x-forwarded-host'), null);
});

test('the hourly refresh and the monitor routes accept the job signatures', async t => {
  const h = routeHarness({ATLAS_CATALOG_REFRESH_SECRET: 'refresh-secret', ATLAS_IMPORT_MONITOR_SECRET: 'monitor-secret'});
  t.after(() => h.db.sqlite.close());
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('catalog',?,?,?)")
    .run(JSON.stringify({revision: 1, entries: [], collections: [], bundledSyncDisabled: true}), Date.now(), owner.userId);
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,?)")
    .run(JSON.stringify({...tariff, fxSource: 'manual'}), Date.now(), owner.userId);
  const sign = async (route, secret, publicSite) => {
    let headers;
    await signedInternalRequest(route, secret, {publicSite, fetcher: async (_url, init) => { headers = Object.fromEntries(new Headers(init.headers)); return new Response('{}'); }});
    return headers;
  };
  const {POST: refresh} = await h.route('app/api/internal/catalog-refresh/route.ts');
  const refreshed = await h.call(refresh, {method: 'POST', url: catalogRefreshPath, headers: await sign(catalogRefreshPath, 'refresh-secret')});
  assert.equal(refreshed.status, 200);
  const body = await refreshed.json();
  assert.equal(body.ok, true);
  assert.equal(body.selected, 0);
  const wrongPath = await h.call(refresh, {method: 'POST', url: catalogRefreshPath, headers: await sign(catalogStockPath, 'refresh-secret')});
  assert.equal(wrongPath.status, 401);
  const {POST: monitor} = await h.route('app/api/internal/import-monitor/route.ts');
  const monitored = await h.call(monitor, {method: 'POST', url: importMonitorPath, headers: await sign(importMonitorPath, 'monitor-secret', true)});
  assert.equal(monitored.status, 200);
  assert.deepEqual(await monitored.json(), {ok: true, live: false}, 'ATLAS_IMPORT_MONITOR=off in tests: nothing is sent');
  const refreshSecret = await h.call(monitor, {method: 'POST', url: importMonitorPath, headers: await sign(importMonitorPath, 'refresh-secret', true)});
  assert.equal(refreshSecret.status, 401, 'the monitor keeps its own secret');
});

test('the VPS units run the job scripts inside atlas-web on their schedules', () => {
  const unit = name => readFileSync(new URL(`deploy/vps/${name}`, root), 'utf8');
  for (const [service, script] of [['atlas-catalog-refresh.service', 'scripts/vps-catalog-refresh.mjs'], ['atlas-import-monitor.service', 'scripts/vps-import-monitor.mjs'], ['atlas-catalog-stock.service', 'scripts/vps-catalog-stock.mjs']]) {
    const text = unit(service);
    assert.match(text, new RegExp(`ExecStart=/usr/bin/docker exec atlas-web node --experimental-strip-types ${script.replace('.', '\\.')}`));
    assert.ok(existsSync(new URL(script, root)), script);
  }
  assert.match(unit('atlas-catalog-refresh.timer'), /OnCalendar=hourly/);
  assert.match(unit('atlas-import-monitor.timer'), /OnCalendar=\*:0\/10/);
  // The refresh waits up to 12 × 15 s for the stock job's lease, each call up to 200 s.
  assert.match(unit('atlas-catalog-refresh.service'), /TimeoutStartSec=420s/);
});
