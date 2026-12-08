import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {
  backupFiles, candidateHash, decideTarget, dependencyChange, diffFiles, changedFiles, healthVerdict, hintChanges, lockHeld,
  managedFiles, needsRestart, parseRevisionResponse, classifyGateway, isGatewayProxy, pruneBackups, readFiles, readyEngines,
  recentFailure, restoreFiles, rollbackPlan, swapFiles, trimLog, validateCandidate,
} from '../deploy/upcloud/gateway-autoupdate.mjs';
import {revisionFrom} from '../lib/build-revision.ts';

const main = 'a'.repeat(40), older = 'b'.repeat(40);
const minute = 60_000;
const proxySource = [
  'export function createImporterProxyServer(){}',
  'const secret=process.env.ATLAS_IMPORT_PROXY_SECRET;const port=process.env.ATLAS_IMPORT_PROXY_PORT;',
  "process.stdout.write('atlas importer proxy ready (engines: fetch)\\n');",
].join('\r\n');

const scratch = mkdtempSync(path.join(tmpdir(), 'atlas-gateway-autoupdate-'));
after(() => rmSync(scratch, {recursive: true, force: true}));
const folder = () => mkdtempSync(path.join(scratch, 'case-'));

function gatewayFiles({hosts = ['www.amazon.com', 'www.nike.com', 'us.puma.com'], hints = {'www.nike.com': 'impersonate'}, proxy = proxySource} = {}) {
  return new Map([
    ['importer-proxy-server.mjs', Buffer.from(proxy)],
    ['merchant-engines.mjs', Buffer.from('export const engineNames = [];\r\n')],
    ['browser-engine.mjs', Buffer.from('export function loadBrowserEngine(){}\r\n')],
    ['supported-store-hosts.json', Buffer.from(JSON.stringify(hosts) + '\n')],
    ['importer-engine-hints.json', Buffer.from(JSON.stringify(hints) + '\n')],
  ]);
}

function write(dir, files) {
  for (const [name, bytes] of files) writeFileSync(path.join(dir, name), bytes);
}

test('production marker: a revision, no marker (older build) or no answer', () => {
  assert.deepEqual(parseRevisionResponse(200, JSON.stringify({revision: main})), {state: 'revision', revision: main});
  assert.equal(parseRevisionResponse(200, '{"revision":null}').state, 'absent');
  assert.equal(parseRevisionResponse(404, '<html>').state, 'absent');
  assert.equal(parseRevisionResponse(200, '<html>').state, 'absent');
  assert.equal(parseRevisionResponse(502, '').state, 'unreachable');
  assert.equal(parseRevisionResponse(200, JSON.stringify({revision: 'A'.repeat(40)})).state, 'absent');
});

test('the gateway follows the revision production runs, not main', () => {
  const base = {main, mainTime: 0, now: 5 * minute, fallbackDelayMs: 15 * minute};
  assert.deepEqual(decideTarget({...base, production: {state: 'revision', revision: main}}), {target: main, basis: 'production'});
  // Production still builds main (or its deploy failed): keep the gateway on what production runs.
  assert.deepEqual(decideTarget({...base, production: {state: 'revision', revision: older}, relation: 'ancestor'}),
    {target: older, basis: 'production-behind-main'});
  assert.ok(decideTarget({...base, production: {state: 'revision', revision: older}, relation: 'unknown'}).wait);
  assert.match(decideTarget({...base, production: {state: 'unreachable', detail: 'timeout'}}).wait, /^production-unreachable/);
  // No marker yet: main only after the fixed delay.
  assert.match(decideTarget({...base, production: {state: 'absent', detail: '404'}}).wait, /^main-younger-than-15min/);
  assert.deepEqual(decideTarget({...base, now: 16 * minute, production: {state: 'absent', detail: '404'}}), {target: main, basis: 'delay-no-marker'});
});

test('build revision placeholder stays unknown outside a git archive build', () => {
  assert.equal(revisionFrom('$Format:%H$'), null);
  assert.equal(revisionFrom(main), main);
  assert.equal(revisionFrom('abc'), null);
});

test('diffing temp folders: same, line endings only, content and new files', () => {
  const live = folder(), next = folder();
  const files = gatewayFiles();
  write(live, files);
  write(next, files);
  let changes = diffFiles(readFiles(next), readFiles(live));
  assert.deepEqual(changedFiles(changes), []);
  assert.equal(needsRestart(changes), false);

  writeFileSync(path.join(next, 'merchant-engines.mjs'), 'export const engineNames = [];\n');
  changes = diffFiles(readFiles(next), readFiles(live));
  assert.deepEqual(changedFiles(changes), ['merchant-engines.mjs']);
  assert.equal(changes.find(item => item.name === 'merchant-engines.mjs').change, 'eol');
  assert.equal(needsRestart(changes), false, 'line endings alone do not restart the gateway');

  writeFileSync(path.join(next, 'supported-store-hosts.json'), JSON.stringify(['www.amazon.com', 'www.nike.com', 'us.puma.com', 'api.hm.com']) + '\n');
  rmSync(path.join(live, 'browser-engine.mjs'));
  changes = diffFiles(readFiles(next), readFiles(live));
  assert.equal(changes.find(item => item.name === 'supported-store-hosts.json').change, 'content');
  assert.equal(changes.find(item => item.name === 'browser-engine.mjs').change, 'new');
  assert.equal(needsRestart(changes), true);
  assert.notEqual(candidateHash(readFiles(next)), candidateHash(readFiles(live)));
});

test('validation: a good candidate, the entry contract, hints and the host-shrink guard', () => {
  const live = ['www.amazon.com', 'www.nike.com', 'us.puma.com', 'www.target.com', 'api.hm.com'];
  const ok = validateCandidate({files: gatewayFiles({hosts: [...live, 'www.uniqlo.com']}), liveHosts: live});
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.hosts, {count: 6, added: ['www.uniqlo.com'], removed: []});

  // 5 → 3 hosts is a 40 % shrink: refused unless the operator overrides it.
  const shrunk = gatewayFiles({hosts: ['www.amazon.com', 'www.nike.com', 'us.puma.com']});
  assert.deepEqual(validateCandidate({files: shrunk, liveHosts: live}).errors, ['hosts:shrink-5-to-3']);
  assert.deepEqual(validateCandidate({files: shrunk, liveHosts: live, allowHostShrink: true}).errors, []);
  // One host out of five (20 %) is still an ordinary change.
  assert.deepEqual(validateCandidate({files: gatewayFiles({hosts: live.slice(0, 4)}), liveHosts: live}).errors, []);

  assert.ok(validateCandidate({files: gatewayFiles({hosts: []})}).errors.includes('hosts:not-a-list'));
  assert.ok(validateCandidate({files: gatewayFiles({hosts: ['Not A Host']})}).errors.includes('hosts:bad-entry'));
  assert.ok(validateCandidate({files: gatewayFiles({hosts: ['a.com', 'a.com']})}).errors.includes('hosts:duplicates'));
  assert.ok(validateCandidate({files: gatewayFiles({hints: {'unknown.example.com': 'browser'}})}).errors.includes('hints:bad-entry'));
  assert.ok(validateCandidate({files: gatewayFiles({hints: {'www.nike.com': 'teleport'}})}).errors.includes('hints:bad-entry'));
  const noEntry = validateCandidate({files: gatewayFiles({proxy: 'export const x = 1;'})}).errors;
  assert.ok(noEntry.includes('contract:createImporterProxyServer'));
  assert.ok(noEntry.includes('contract:ready'));
  const empty = gatewayFiles();
  empty.set('browser-engine.mjs', Buffer.alloc(0));
  assert.ok(validateCandidate({files: empty}).errors.includes('empty:browser-engine.mjs'));
});

test('hint changes for the dry-run report', () => {
  assert.deepEqual(hintChanges({'a.com': 'browser', 'b.com': 'impersonate'}, {'a.com': 'impersonate', 'c.com': 'browser'}),
    {count: 2, added: ['c.com'], removed: ['b.com'], changed: ['a.com']});
});

test('a dependency change blocks the update instead of installing', () => {
  const pkg = dependencies => JSON.stringify({name: 'atlas-import-proxy', dependencies});
  assert.equal(dependencyChange(pkg({impit: '0.14.5'}), pkg({impit: '0.14.5'})), undefined);
  assert.equal(dependencyChange(JSON.stringify({description: 'old', dependencies: {impit: '0.14.5'}}), pkg({impit: '0.14.5'})), undefined);
  assert.equal(dependencyChange(pkg({impit: '0.14.5'}), pkg({impit: '0.15.0'})), 'impit 0.14.5->0.15.0');
  assert.equal(dependencyChange(pkg({impit: '0.14.5'}), pkg({impit: '0.14.5', ws: '8.0.0'})), 'ws -->8.0.0');
  assert.equal(dependencyChange('', pkg({impit: '0.14.5'})), 'gateway package.json unreadable');
});

test('ready line engines', () => {
  const log = 'x\natlas importer proxy ready (engines: fetch, impersonate, browser)\n{"browser":"ready"}\natlas importer proxy ready (engines: fetch)\n';
  assert.deepEqual(readyEngines(log), ['fetch']);
  assert.equal(readyEngines('{"host":"www.amazon.com"}'), undefined);
});

test('health verdict and the rollback decision', () => {
  const probe = {ok: true, detail: 'signed'};
  const healthy = {oldPid: 10, pid: 11, ready: ['fetch', 'impersonate', 'browser'], baselineEngines: ['fetch', 'impersonate', 'browser'], probe};
  assert.deepEqual(healthVerdict(healthy), {ok: true, reason: 'healthy'});
  assert.deepEqual(rollbackPlan(healthVerdict(healthy)), {rollback: false});

  assert.equal(healthVerdict({...healthy, pid: undefined}).reason, 'no-proxy-process');
  assert.equal(healthVerdict({...healthy, ready: undefined}).reason, 'no-ready-line');
  assert.equal(healthVerdict({...healthy, ready: ['fetch', 'browser']}).reason, 'engines-lost:impersonate');
  assert.equal(healthVerdict({...healthy, probe: {ok: false, detail: 'signed-401'}}).reason, 'probe:signed-401');
  assert.deepEqual(rollbackPlan(healthVerdict({...healthy, probe: undefined})), {rollback: true, restart: true});
  // The kill did not take: the old process still runs the old code, files go back without another restart.
  const stuck = healthVerdict({...healthy, pid: 10});
  assert.equal(stuck.reason, 'not-restarted');
  assert.deepEqual(rollbackPlan(stuck), {rollback: true, restart: false});
  // A truncated log gives no baseline: any engine set is accepted.
  assert.equal(healthVerdict({...healthy, baselineEngines: undefined, ready: ['fetch']}).ok, true);
  // The port must belong to the new child: an orphan answering the probes is not a healthy update.
  assert.equal(healthVerdict({...healthy, portOwner: 11}).ok, true);
  assert.equal(healthVerdict({...healthy, portOwner: 99}).reason, 'port-held-by-99');
  assert.equal(healthVerdict({...healthy, portOwner: null}).reason, 'port-not-listening');
  assert.deepEqual(rollbackPlan(healthVerdict({...healthy, portOwner: 99})), {rollback: true, restart: true});
});

const gatewayDir = 'C:\\Users\\WS\\.codex\\runtime\\atlas-tashkent-proxy';
const supervisorProcess = {
  ProcessId: 7768, ParentProcessId: 1, Name: 'node.exe',
  CommandLine: '"C:\\Program Files\\nodejs\\node.exe"  "C:\\Users\\WS\\.codex\\runtime\\atlas-tashkent-proxy\\supervisor.mjs"',
};
const child = {ProcessId: 28864, ParentProcessId: 7768, Name: 'node.exe', CommandLine: '"C:/Program Files/nodejs/node.exe" importer-proxy-server.mjs'};

test('what counts as the gateway proxy process: only node running the gateway folder\'s importer-proxy-server.mjs', () => {
  assert.equal(isGatewayProxy(child, gatewayDir), true);
  assert.equal(isGatewayProxy({...child, CommandLine: 'node "C:/Users/WS/.codex/runtime/atlas-tashkent-proxy/importer-proxy-server.mjs"'}, gatewayDir), true);
  assert.equal(isGatewayProxy({...child, CommandLine: 'C:\\nodejs\\node.exe C:\\Users\\WS\\.codex\\runtime\\atlas-tashkent-proxy\\importer-proxy-server.mjs'}, gatewayDir), true);
  // The repository copy, another folder, extra arguments, another program: never.
  assert.equal(isGatewayProxy({...child, CommandLine: 'node deploy/upcloud/importer-proxy-server.mjs'}, gatewayDir), false);
  assert.equal(isGatewayProxy({...child, CommandLine: 'node "C:/other/importer-proxy-server.mjs"'}, gatewayDir), false);
  assert.equal(isGatewayProxy({...child, CommandLine: 'node --inspect importer-proxy-server.mjs'}, gatewayDir), false);
  assert.equal(isGatewayProxy({...child, Name: 'chrome.exe', CommandLine: 'chrome.exe importer-proxy-server.mjs'}, gatewayDir), false);
  assert.equal(isGatewayProxy({...child, CommandLine: '"C:/Program Files/nodejs/node.exe" supervisor.mjs'}, gatewayDir), false);
});

test('gateway processes: the supervisor\'s child, an orphan on the port, anything else left alone', () => {
  const chrome = {ProcessId: 5000, ParentProcessId: 28864, Name: 'chrome.exe', CommandLine: 'chrome.exe --remote-debugging-port=9339'};
  assert.deepEqual(classifyGateway({list: [supervisorProcess, child, chrome], supervisorPid: 7768, portOwner: 28864, gatewayDir}),
    {supervisor: {pid: 7768}, proxy: {pid: 28864}, proxies: 1, portOwner: 28864});

  // 8 December 2026: an earlier proxy (its supervisor gone) holds 8789 while the live supervisor's child crash-loops.
  const orphan = {ProcessId: 4100, ParentProcessId: 3900, Name: 'node.exe', CommandLine: child.CommandLine};
  assert.deepEqual(classifyGateway({list: [supervisorProcess, child, orphan, orphan], supervisorPid: 7768, portOwner: 4100, gatewayDir}),
    {supervisor: {pid: 7768}, proxy: {pid: 28864}, proxies: 1, portOwner: 4100, orphan: {pid: 4100}});
  // Something else on the port is reported, never a candidate to stop.
  const other = {ProcessId: 4200, ParentProcessId: 1, Name: 'python.exe', CommandLine: 'python -m http.server 8789'};
  const foreign = classifyGateway({list: [supervisorProcess, child, other], supervisorPid: 7768, portOwner: 4200, gatewayDir});
  assert.equal(foreign.orphan, undefined);
  assert.equal(foreign.foreignOwner, 4200);
  // supervisor.pid names a reused PID: no live supervisor, so no child to restart (and run() never stops an orphan then).
  assert.deepEqual(classifyGateway({list: [{...supervisorProcess, CommandLine: 'notepad.exe'}, child], supervisorPid: 7768, portOwner: 28864, gatewayDir}),
    {proxies: 0, portOwner: 28864, orphan: {pid: 28864}});
  // Two children of the live supervisor: no single one to restart.
  assert.equal(classifyGateway({list: [supervisorProcess, child, {...child, ProcessId: 3}], supervisorPid: 7768, portOwner: null, gatewayDir}).proxy, undefined);
});

test('backup, atomic swap and rollback restore the exact previous files', () => {
  const gateway = folder(), candidate = folder(), backups = folder();
  const before = gatewayFiles();
  write(gateway, before);
  writeFileSync(path.join(gateway, 'gateway-secret'), 'f'.repeat(64));
  const next = gatewayFiles({hosts: ['www.amazon.com', 'www.nike.com', 'us.puma.com', 'api.hm.com']});
  write(candidate, next);
  const changed = changedFiles(diffFiles(readFiles(candidate), readFiles(gateway)));
  assert.deepEqual(changed, ['supported-store-hosts.json']);

  const backup = backupFiles(gateway, path.join(backups, '2026-12-08-a'), changed, {revision: main});
  swapFiles(candidate, gateway, changed);
  assert.deepEqual(readFileSync(path.join(gateway, 'supported-store-hosts.json')), next.get('supported-store-hosts.json'));
  assert.equal(readdirSync(gateway).some(name => name.endsWith('.autoupdate-tmp')), false);

  assert.deepEqual(restoreFiles(backup, gateway), ['supported-store-hosts.json']);
  for (const name of managedFiles) assert.deepEqual(readFileSync(path.join(gateway, name)), before.get(name), name);
  assert.equal(readFileSync(path.join(gateway, 'gateway-secret'), 'utf8'), 'f'.repeat(64));

  // Only managed names are ever written.
  assert.throws(() => swapFiles(candidate, gateway, ['gateway-secret']), /refusing/);
  assert.throws(() => backupFiles(gateway, path.join(backups, 'x'), ['supervisor.mjs']), /refusing/);
});

test('a file that did not exist before the update is removed on rollback', () => {
  const gateway = folder(), candidate = folder(), backups = folder();
  write(gateway, new Map([...gatewayFiles()].filter(([name]) => name !== 'importer-engine-hints.json')));
  write(candidate, gatewayFiles());
  const backup = backupFiles(gateway, path.join(backups, 'b'), ['importer-engine-hints.json']);
  swapFiles(candidate, gateway, ['importer-engine-hints.json']);
  assert.ok(existsSync(path.join(gateway, 'importer-engine-hints.json')));
  restoreFiles(backup, gateway);
  assert.equal(existsSync(path.join(gateway, 'importer-engine-hints.json')), false);
});

test('backups are pruned to the newest ones', () => {
  const root = folder();
  for (const name of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) mkdirSync(path.join(root, name));
  pruneBackups(root, 2);
  assert.deepEqual(readdirSync(root).sort(), ['2026-12-03', '2026-12-04']);
});

test('failure cooldown, lock and log cap', () => {
  const hash = 'h'.repeat(64), hour = 60 * minute;
  assert.equal(recentFailure({hash, at: 0}, hash, 2 * hour, 3 * hour), true);
  assert.equal(recentFailure({hash, at: 0}, hash, 4 * hour, 3 * hour), false);
  assert.equal(recentFailure({hash: 'other', at: 0}, hash, hour, 3 * hour), false);
  assert.equal(recentFailure(undefined, hash, hour, 3 * hour), false);

  assert.equal(lockHeld({pid: 5, at: 0}, minute, () => true), true);
  assert.equal(lockHeld({pid: 5, at: 0}, minute, () => false), false, 'dead holder');
  assert.equal(lockHeld({pid: 5, at: 0}, 31 * minute, () => true), false, 'stale lock');
  assert.equal(lockHeld(undefined, minute, () => true), false);

  assert.equal(trimLog('line one\nline two\nline three\n', 12), 'line three\n');
  assert.equal(trimLog('short\n', 100), 'short\n');
});
