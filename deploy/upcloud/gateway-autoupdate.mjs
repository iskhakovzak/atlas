/**
 * Atlas Tashkent gateway auto-update (8 December 2026).
 *
 * The browser gateway on the owner's Windows PC runs copies of three files from this folder (importer-proxy-server.mjs,
 * merchant-engines.mjs, browser-engine.mjs) and two lists generated from lib/importer/stores.ts
 * (supported-store-hosts.json, importer-engine-hints.json). They used to be copied by hand after each merge, and the
 * site and the gateway drifted twice in November. This script keeps them in step with the revision production runs:
 *
 *   1. its own clone of GitHub main (ATLAS_GATEWAY_SRC, blobless): `git fetch` + hard reset, nothing else is touched;
 *   2. production's public build revision (GET https://atlasmarket.uz/api/revision): the gateway takes exactly the
 *      revision production runs once it is on main; without the marker (old build), main 15 min after its commit;
 *   3. the five files are built into a candidate folder inside the gateway folder (so `impit` resolves as it does live),
 *      checked (node --check, JSON, host list not shrinking by more than 20 %, the proxy entry contract, a smoke run of
 *      the candidate proxy on a random loopback port), compared with the live files;
 *   4. nothing changed → exit. Changed → back up, swap each file by rename, kill only the importer-proxy-server.mjs
 *      child of supervisor.mjs (the supervisor starts it again in 5 s), wait for the "ready" line and the local probes
 *      (unauthenticated 404/401 plus a signed request for a host outside the allowlist → 400: no store is contacted),
 *      and put the old files back automatically if the new process is not healthy within 90 s. Health includes "the
 *      process listening on 127.0.0.1:8789 is the supervisor's own child".
 *   5. every real run first checks who holds the gateway port: an orphaned importer-proxy-server.mjs (a node process
 *      running the gateway's file whose parent is not the live supervisor) is stopped, so the supervisor's child, which
 *      otherwise crash-loops on EADDRINUSE, takes the port with the files on disk. Nothing else is ever stopped.
 *
 * A change in deploy/upcloud/package.json dependencies is never installed automatically: the run logs
 * "needs manual npm install" and skips. Never written: gateway-secret (read only for the signed probe, never printed),
 * chrome-profile, known_hosts, tunnel keys, supervisor.mjs, package files, node_modules, cloudflared.
 *
 *   node deploy/upcloud/gateway-autoupdate.mjs --dry-run         what would change (no swap, no restart)
 *   node deploy/upcloud/gateway-autoupdate.mjs                   one real run (what the scheduled task does)
 *   node deploy/upcloud/gateway-autoupdate.mjs --allow-host-shrink   accept a host list more than 20 % shorter
 *   node deploy/upcloud/gateway-autoupdate.mjs --install | --uninstall   Windows task "Atlas Gateway Auto-Update"
 *
 * One compact line per run goes to atlas-gateway-autoupdate.log (capped) in ATLAS_GATEWAY_AUTOUPDATE_DIR.
 * Operations: deploy/upcloud/importer-proxy.md, section «Автообновление шлюза».
 */
import {spawnSync} from 'node:child_process';
import {createHash, createHmac, randomBytes} from 'node:crypto';
import {
  appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync,
  statSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const codeFiles = ['importer-proxy-server.mjs', 'merchant-engines.mjs', 'browser-engine.mjs'];
export const hostsFile = 'supported-store-hosts.json';
export const hintsFile = 'importer-engine-hints.json';
export const managedFiles = [...codeFiles, hostsFile, hintsFile];
export const taskName = 'Atlas Gateway Auto-Update';
const candidateFolder = '.autoupdate-candidate';
const readyPattern = /atlas importer proxy ready \(engines: ([^)]*)\)/g;
// What supervisor.mjs relies on: it runs the file as a script with these variables and waits for nothing else; this
// updater waits for the ready line.
const entryContract = ['export function createImporterProxyServer', 'ATLAS_IMPORT_PROXY_SECRET', 'ATLAS_IMPORT_PROXY_PORT', 'atlas importer proxy ready'];

export function settings(env = process.env) {
  const runtime = path.join(os.homedir(), '.codex', 'runtime');
  return {
    repository: env.ATLAS_GATEWAY_REPOSITORY ?? 'https://github.com/iskhakovzak/atlas.git',
    gatewayDir: env.ATLAS_GATEWAY_DIR ?? path.join(runtime, 'atlas-tashkent-proxy'),
    sourceDir: env.ATLAS_GATEWAY_SRC ?? path.join(runtime, 'atlas-gateway-src'),
    homeDir: env.ATLAS_GATEWAY_AUTOUPDATE_DIR ?? path.join(runtime, 'atlas-gateway-autoupdate'),
    revisionUrl: env.ATLAS_REVISION_URL ?? 'https://atlasmarket.uz/api/revision',
    port: Number(env.ATLAS_GATEWAY_PORT ?? 8789),
    fallbackDelayMs: 15 * 60_000,
    failureCooldownMs: 3 * 3_600_000,
    healthTimeoutMs: 90_000,
    maxHostShrink: 0.2,
    keepBackups: 10,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Decisions (pure)

/** Production's answer to GET /api/revision: a revision, no marker (older build, 404), or no answer. */
export function parseRevisionResponse(status, text) {
  if (status === 404) return {state: 'absent', detail: '404'};
  if (status !== 200) return {state: 'unreachable', detail: `http-${status}`};
  let value;
  try { value = JSON.parse(text)?.revision; } catch { return {state: 'absent', detail: 'not-json'}; }
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) ? {state: 'revision', revision: value} : {state: 'absent', detail: 'no-revision'};
}

/**
 * Which revision the gateway should run. `relation` says how production's revision relates to main in the clone
 * ('ancestor' when main contains it). Production running main → main; production behind (a deploy still building or
 * failed) → production's own revision, so the gateway never runs code the site does not; a revision main does not
 * contain → wait. No marker → main once its commit is `fallbackDelayMs` old (the VPS deploy usually finishes within it).
 */
export function decideTarget({main, mainTime, production, relation, now, fallbackDelayMs}) {
  if (production.state === 'unreachable') return {wait: `production-unreachable:${production.detail}`};
  if (production.state === 'revision') {
    if (production.revision === main) return {target: main, basis: 'production'};
    if (relation === 'ancestor') return {target: production.revision, basis: 'production-behind-main'};
    return {wait: 'production-revision-not-on-main'};
  }
  const age = now - mainTime;
  if (age >= fallbackDelayMs) return {target: main, basis: 'delay-no-marker'};
  return {wait: `main-younger-than-${Math.round(fallbackDelayMs / 60_000)}min`};
}

const normalizeEol = buffer => buffer.toString('utf8').replace(/\r\n/g, '\n');

/** Per managed file: 'same', 'eol' (only line endings differ: no restart needed), 'content', 'new' or 'missing'. */
export function diffFiles(candidate, live) {
  return managedFiles.map(name => {
    const next = candidate.get(name), current = live.get(name);
    if (!next) return {name, change: 'missing'};
    if (!current) return {name, change: 'new'};
    if (next.equals(current)) return {name, change: 'same'};
    return {name, change: normalizeEol(next) === normalizeEol(current) ? 'eol' : 'content'};
  });
}

export const changedFiles = changes => changes.filter(item => item.change !== 'same').map(item => item.name);
export const needsRestart = changes => changes.some(item => item.change === 'content' || item.change === 'new');

function parseJson(buffer) {
  try { return buffer ? JSON.parse(buffer.toString('utf8')) : undefined; } catch { return undefined; }
}

/** Static checks of the candidate files. `liveHosts` is the running allowlist (for the shrink guard). */
export function validateCandidate({files, liveHosts, allowHostShrink = false, maxShrink = 0.2}) {
  const errors = [];
  for (const name of managedFiles) if (!files.get(name)?.length) errors.push(`empty:${name}`);
  const hosts = parseJson(files.get(hostsFile));
  const report = {count: 0, added: [], removed: []};
  if (!Array.isArray(hosts) || !hosts.length) errors.push('hosts:not-a-list');
  else {
    if (hosts.some(host => typeof host !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host))) errors.push('hosts:bad-entry');
    if (new Set(hosts).size !== hosts.length) errors.push('hosts:duplicates');
    report.count = hosts.length;
    if (Array.isArray(liveHosts)) {
      const before = new Set(liveHosts), after = new Set(hosts);
      report.added = hosts.filter(host => !before.has(host));
      report.removed = liveHosts.filter(host => !after.has(host));
      if (!allowHostShrink && liveHosts.length && hosts.length < liveHosts.length * (1 - maxShrink)) {
        errors.push(`hosts:shrink-${liveHosts.length}-to-${hosts.length}`);
      }
    }
  }
  const hints = parseJson(files.get(hintsFile));
  if (!hints || typeof hints !== 'object' || Array.isArray(hints)) errors.push('hints:not-an-object');
  else if (Array.isArray(hosts)) {
    const known = new Set(hosts);
    for (const [host, engine] of Object.entries(hints)) {
      if (!known.has(host) || !['impersonate', 'browser'].includes(engine)) { errors.push('hints:bad-entry'); break; }
    }
  }
  const proxy = files.get('importer-proxy-server.mjs')?.toString('utf8') ?? '';
  for (const needle of entryContract) if (!proxy.includes(needle)) errors.push(`contract:${needle.split(' ').at(-1)}`);
  return {errors, hosts: report};
}

/** Hint changes for the dry-run report. */
export function hintChanges(liveHints = {}, hints = {}) {
  const added = Object.keys(hints).filter(host => !(host in liveHints));
  const removed = Object.keys(liveHints).filter(host => !(host in hints));
  const changed = Object.keys(hints).filter(host => host in liveHints && liveHints[host] !== hints[host]);
  return {count: Object.keys(hints).length, added, removed, changed};
}

/** A difference in the proxy's npm dependencies (the gateway's node_modules is never installed automatically). */
export function dependencyChange(liveText, repoText) {
  const read = text => {
    try {
      const value = JSON.parse(text);
      return {...value.dependencies, ...value.optionalDependencies};
    } catch { return undefined; }
  };
  const live = read(liveText), next = read(repoText);
  if (!next) return 'repository package.json unreadable';
  if (!live) return 'gateway package.json unreadable';
  const names = [...new Set([...Object.keys(live), ...Object.keys(next)])].sort();
  const differences = names.filter(name => live[name] !== next[name]).map(name => `${name} ${live[name] ?? '-'}->${next[name] ?? '-'}`);
  return differences.length ? differences.join(', ') : undefined;
}

/** Engines in the last "atlas importer proxy ready" line of a log excerpt, or undefined when there is none. */
export function readyEngines(text) {
  const matches = [...String(text).matchAll(readyPattern)];
  return matches.length ? matches.at(-1)[1].split(',').map(name => name.trim()).filter(Boolean) : undefined;
}

/**
 * Health of the proxy after a restart. `oldPid` is the process that was killed (the new one must differ), `ready` the
 * engines of a ready line written after the restart, `baselineEngines` those of the last ready line before it (an
 * update must not lose an engine, e.g. impit), `portOwner` the PID listening on the gateway port (null: nobody,
 * undefined: unknown), `probe` the local probe result.
 */
export function healthVerdict({oldPid, pid, portOwner, ready, baselineEngines, probe}) {
  if (!pid) return {ok: false, reason: 'no-proxy-process'};
  if (oldPid !== undefined && pid === oldPid) return {ok: false, reason: 'not-restarted'};
  // The probes must reach the supervisor's own child, not an orphan of an earlier run on the same port.
  if (portOwner === null) return {ok: false, reason: 'port-not-listening'};
  if (portOwner !== undefined && portOwner !== pid) return {ok: false, reason: `port-held-by-${portOwner}`};
  if (!ready) return {ok: false, reason: 'no-ready-line'};
  const lost = (baselineEngines ?? []).filter(name => !ready.includes(name));
  if (lost.length) return {ok: false, reason: `engines-lost:${lost.join('+')}`};
  if (!probe?.ok) return {ok: false, reason: `probe:${probe?.detail ?? 'none'}`};
  return {ok: true, reason: 'healthy'};
}

/** What to do after the health wait: keep the update, or roll back (and whether the old process still runs). */
export function rollbackPlan(verdict) {
  if (verdict.ok) return {rollback: false};
  // The kill did not take: the old process still runs the old code, so putting the files back is enough.
  return {rollback: true, restart: verdict.reason !== 'not-restarted'};
}

/**
 * A node process running the gateway's importer-proxy-server.mjs: `node importer-proxy-server.mjs` exactly as
 * supervisor.mjs starts it (relative, its working folder is the gateway folder; Windows does not report a process's
 * working folder) or with the absolute path of the file in the gateway folder. Nothing else is ever stopped.
 */
export function isGatewayProxy(item, gatewayDir) {
  if (!/^node(\.exe)?$/i.test(item?.Name ?? '')) return false;
  const match = /^\s*(?:"(?:[^"]*[\\/])?node(?:\.exe)?"|(?:[^\s"]*[\\/])?node(?:\.exe)?)\s+(?:"([^"]+)"|(\S+))\s*$/i.exec(item.CommandLine ?? '');
  if (!match) return false;
  const script = (match[1] ?? match[2]).replace(/\\/g, '/').toLowerCase();
  const folder = gatewayDir.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return script === 'importer-proxy-server.mjs' || script === `${folder}/importer-proxy-server.mjs`;
}

/**
 * The live supervisor (supervisor.pid), its single importer-proxy-server.mjs child, and who listens on the gateway
 * port. `orphan`: a gateway proxy process that is not the live supervisor's child but holds the port (8 December 2026:
 * one held 8789 while the supervisor restarted its own child 368 times on EADDRINUSE, so updated files never ran).
 * `foreignOwner`: anything else on the port, never touched.
 */
export function classifyGateway({list, supervisorPid, portOwner, gatewayDir}) {
  const byPid = new Map(list.map(item => [item.ProcessId, item]));
  const unique = [...byPid.values()];
  const live = supervisorPid !== undefined && /supervisor\.mjs/i.test(byPid.get(supervisorPid)?.CommandLine ?? '');
  const proxies = live ? unique.filter(item => item.ParentProcessId === supervisorPid && isGatewayProxy(item, gatewayDir)) : [];
  const result = {proxies: proxies.length, portOwner};
  if (live) result.supervisor = {pid: supervisorPid};
  if (proxies.length === 1) result.proxy = {pid: proxies[0].ProcessId};
  if (Number.isInteger(portOwner) && portOwner !== result.proxy?.pid) {
    const owner = byPid.get(portOwner);
    if (owner && !(live && owner.ParentProcessId === supervisorPid) && isGatewayProxy(owner, gatewayDir)) result.orphan = {pid: portOwner};
    else result.foreignOwner = portOwner;
  }
  return result;
}

/** The same candidate failed recently: do not restart the gateway for it again within the cooldown. */
export function recentFailure(failure, hash, now, cooldownMs) {
  return Boolean(failure && failure.hash === hash && now - failure.at < cooldownMs);
}

export function candidateHash(files) {
  const hash = createHash('sha256');
  for (const name of managedFiles) hash.update(name).update('\0').update(files.get(name) ?? Buffer.alloc(0)).update('\0');
  return hash.digest('hex');
}

export function lockHeld(holder, now, alive, maxAgeMs = 30 * 60_000) {
  return Number.isInteger(holder?.pid) && Number.isFinite(holder?.at) && now - holder.at < maxAgeMs && alive(holder.pid);
}

export function trimLog(text, keep) {
  if (text.length <= keep) return text;
  const tail = text.slice(-keep);
  const newline = tail.indexOf('\n');
  return newline >= 0 ? tail.slice(newline + 1) : tail;
}

export function signedRequest(secret, payload, now = Date.now()) {
  const body = JSON.stringify(payload);
  const timestamp = String(now);
  const nonce = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', secret).update(`${timestamp}\n${nonce}\n${body}`).digest('hex');
  return {
    body,
    headers: {'content-type': 'application/json', 'x-atlas-proxy-timestamp': timestamp, 'x-atlas-proxy-nonce': nonce, 'x-atlas-proxy-signature': signature},
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Files

export function readFiles(dir, names = managedFiles) {
  const files = new Map();
  for (const name of names) {
    try { files.set(name, readFileSync(path.join(dir, name))); } catch { /* absent */ }
  }
  return files;
}

function assertManaged(names) {
  for (const name of names) if (!managedFiles.includes(name)) throw new Error(`refusing to write ${name}`);
}

function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { renameSync(from, to); return; } catch (error) {
      // An antivirus scan or an indexer can hold a just-written file for a moment on Windows.
      if (attempt >= 9 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

/** Replace one file by rename within its folder: a reader sees the old or the new file, never a half-written one. */
function replaceFile(source, target) {
  const temporary = `${target}.autoupdate-tmp`;
  copyFileSync(source, temporary);
  renameWithRetry(temporary, target);
}

export function backupFiles(gatewayDir, backupDir, names, meta = {}) {
  assertManaged(names);
  mkdirSync(backupDir, {recursive: true});
  const present = [];
  for (const name of names) {
    const from = path.join(gatewayDir, name);
    if (!existsSync(from)) continue;
    copyFileSync(from, path.join(backupDir, name));
    present.push(name);
  }
  writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify({...meta, names, present}, null, 2) + '\n');
  return backupDir;
}

export function swapFiles(candidateDir, gatewayDir, names) {
  assertManaged(names);
  for (const name of names) replaceFile(path.join(candidateDir, name), path.join(gatewayDir, name));
}

/** Put the backed-up files back; a file that did not exist before the update is removed. */
export function restoreFiles(backupDir, gatewayDir) {
  const manifest = JSON.parse(readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
  assertManaged(manifest.names);
  for (const name of manifest.names) {
    const target = path.join(gatewayDir, name);
    if (manifest.present.includes(name)) replaceFile(path.join(backupDir, name), target);
    else rmSync(target, {force: true});
  }
  return manifest.names;
}

export function pruneBackups(backupRoot, keep) {
  if (!existsSync(backupRoot)) return;
  const folders = readdirSync(backupRoot, {withFileTypes: true}).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  for (const name of folders.slice(0, Math.max(0, folders.length - keep))) rmSync(path.join(backupRoot, name), {recursive: true, force: true});
}

// ---------------------------------------------------------------------------------------------------------------
// Processes, git, gateway probes

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function gitExecutable() {
  if (process.env.ATLAS_GIT) return process.env.ATLAS_GIT;
  const windowsGit = 'C:/Program Files/Git/cmd/git.exe';
  return process.platform === 'win32' && existsSync(windowsGit) ? windowsGit : 'git';
}

function git(args, {cwd, timeout = 180_000, check = true} = {}) {
  const result = spawnSync(gitExecutable(), args, {
    cwd, encoding: 'utf8', windowsHide: true, timeout,
    env: {...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never'},
  });
  if (result.error) throw new Error(`git ${args[0]}: ${result.error.message}`);
  if (check && result.status !== 0) throw new Error(`git ${args[0]} failed: ${(result.stderr ?? '').trim().split('\n').at(-1)}`);
  return result;
}

function ensureClone(sourceDir, repository) {
  if (existsSync(path.join(sourceDir, '.git')) && git(['rev-parse', '--is-inside-work-tree'], {cwd: sourceDir, check: false}).status === 0) return;
  if (existsSync(sourceDir)) {
    // Only the private clone is ever removed (an interrupted first clone).
    if (path.basename(sourceDir) !== 'atlas-gateway-src') throw new Error(`${sourceDir} is not a git clone`);
    rmSync(sourceDir, {recursive: true, force: true});
  }
  mkdirSync(path.dirname(sourceDir), {recursive: true});
  // Blobless: all commits (to place production's revision on main), file contents only for checked-out revisions.
  git(['clone', '--quiet', '--filter=blob:none', '--no-checkout', '--branch', 'main', repository, sourceDir], {timeout: 600_000});
}

function fetchMain(sourceDir) {
  // CRLF working files, as the live gateway files have always been copied from a Windows checkout.
  git(['config', 'core.autocrlf', 'true'], {cwd: sourceDir});
  git(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], {cwd: sourceDir});
  const main = git(['rev-parse', '--verify', 'refs/remotes/origin/main^{commit}'], {cwd: sourceDir}).stdout.trim();
  const mainTime = Number(git(['show', '-s', '--format=%ct', main], {cwd: sourceDir}).stdout.trim()) * 1000;
  return {main, mainTime};
}

function relationToMain(sourceDir, revision, main) {
  if (revision === main) return 'same';
  return git(['merge-base', '--is-ancestor', revision, main], {cwd: sourceDir, check: false}).status === 0 ? 'ancestor' : 'unknown';
}

function checkout(sourceDir, revision) {
  git(['reset', '--quiet', '--hard', revision], {cwd: sourceDir});
  git(['clean', '-ffdxq'], {cwd: sourceDir});
  const head = git(['rev-parse', 'HEAD'], {cwd: sourceDir}).stdout.trim();
  if (head !== revision) throw new Error(`checkout ended on ${head.slice(0, 7)}`);
}

export async function readProduction(url, fetcher = fetch) {
  try {
    const response = await fetcher(url, {headers: {accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(15_000)});
    return parseRevisionResponse(response.status, await response.text());
  } catch (error) {
    return {state: 'unreachable', detail: error?.name === 'TimeoutError' ? 'timeout' : 'network'};
  }
}

function buildCandidate(sourceDir, candidateDir) {
  rmSync(candidateDir, {recursive: true, force: true});
  mkdirSync(candidateDir, {recursive: true});
  for (const name of codeFiles) copyFileSync(path.join(sourceDir, 'deploy', 'upcloud', name), path.join(candidateDir, name));
  // lib/importer/stores.ts has no imports: the export runs from the clone with this Node and no node_modules.
  const result = spawnSync(process.execPath, [
    '--experimental-strip-types', '--no-warnings', path.join('scripts', 'export-importer-hosts.mjs'),
    path.join(candidateDir, hostsFile), path.join(candidateDir, hintsFile),
  ], {cwd: sourceDir, encoding: 'utf8', windowsHide: true, timeout: 60_000});
  if (result.status !== 0) throw new Error(`export-importer-hosts failed: ${(result.stderr || result.error?.message || '').trim().split('\n').at(-1)}`);
}

function syntaxErrors(candidateDir) {
  return codeFiles.filter(name => spawnSync(process.execPath, ['--check', path.join(candidateDir, name)], {windowsHide: true, timeout: 30_000}).status !== 0)
    .map(name => `syntax:${name}`);
}

/** Runs this script with --smoke in a child: imports the candidate proxy and serves the probes on a random port. */
function smokeCandidate(candidateDir) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ATLAS_')));
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--smoke', candidateDir], {
    cwd: candidateDir, env, encoding: 'utf8', windowsHide: true, timeout: 60_000,
  });
  const detail = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n').at(-1) || result.error?.message || `exit-${result.status}`;
  return {ok: result.status === 0, detail: detail.replace(/\s+/g, ' ').slice(0, 160)};
}

async function smoke(candidateDir) {
  const candidate = await import(pathToFileURL(path.join(candidateDir, 'importer-proxy-server.mjs')).href);
  for (const name of ['createImporterProxyServer', 'safeMerchantTarget']) {
    if (typeof candidate[name] !== 'function') throw new Error(`export ${name} missing`);
  }
  const hosts = JSON.parse(readFileSync(path.join(candidateDir, hostsFile), 'utf8'));
  const engineHints = JSON.parse(readFileSync(path.join(candidateDir, hintsFile), 'utf8'));
  const secret = randomBytes(32).toString('hex');
  const server = candidate.createImporterProxyServer({
    secret, allowedHosts: new Set(hosts), engineHints, fetcher: async () => { throw new Error('smoke: no network'); },
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  try {
    const probe = await probeGateway(server.address().port, secret);
    if (!probe.ok) throw new Error(`probe ${probe.detail}`);
  } finally { server.close(); }
}

/**
 * Local probes, no store contacted: GET / → 404, unsigned POST → 401, and with the secret a signed request for a host
 * outside the allowlist → 400 invalid_target_or_headers (proves the secret and the allowlist loaded).
 */
export async function probeGateway(port, secret) {
  const base = `http://127.0.0.1:${port}`;
  const call = async (pathname, init) => {
    try {
      const response = await fetch(base + pathname, {...init, signal: AbortSignal.timeout(4000)});
      return {status: response.status, body: await response.text()};
    } catch { return {status: 0, body: ''}; }
  };
  const root = await call('/', {method: 'GET'});
  if (root.status !== 404) return {ok: false, detail: `root-${root.status}`};
  const unsigned = await call('/v1/fetch', {method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'});
  if (unsigned.status !== 401) return {ok: false, detail: `unsigned-${unsigned.status}`};
  if (!secret) return {ok: true, detail: 'unsigned-only'};
  const signed = signedRequest(secret, {version: 1, url: 'https://gateway-probe.invalid/', method: 'GET', headers: {}});
  const answer = await call('/v1/fetch', {method: 'POST', headers: signed.headers, body: signed.body});
  if (answer.status !== 400 || !answer.body.includes('invalid_target_or_headers')) return {ok: false, detail: `signed-${answer.status}`};
  return {ok: true, detail: 'signed'};
}

function readSecret(gatewayDir) {
  try {
    const value = readFileSync(path.join(gatewayDir, 'gateway-secret'), 'utf8').trim();
    return /^[a-f0-9]{64,}$/i.test(value) ? value : undefined;
  } catch { return undefined; }
}

/** One PowerShell call: the live supervisor, its children and the process listening on 127.0.0.1:<port>. */
function inspectGateway(config) {
  let supervisorPid;
  try { supervisorPid = Number(readFileSync(path.join(config.gatewayDir, 'supervisor.pid'), 'utf8').trim()); } catch { /* none */ }
  if (!Number.isInteger(supervisorPid) || supervisorPid <= 0) supervisorPid = undefined;
  const script = [
    '$owner = $null; $known = $true',
    'if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {' +
      ` $owner = (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort ${Number(config.port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess` +
      ' } else { $known = $false }',
    '$list = @()',
    supervisorPid ? `$list += @(Get-CimInstance Win32_Process -Filter "ProcessId=${supervisorPid} OR ParentProcessId=${supervisorPid}")` : '',
    'if ($owner) { $list += @(Get-CimInstance Win32_Process -Filter "ProcessId=$owner") }',
    '[pscustomobject]@{owner = $owner; known = $known; list = @($list | Select-Object ProcessId,ParentProcessId,Name,CommandLine)} | ConvertTo-Json -Compress -Depth 4',
  ].filter(Boolean).join('; ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {encoding: 'utf8', windowsHide: true, timeout: 30_000});
  if (result.status !== 0 || !result.stdout?.trim()) return {inspected: false};
  try {
    const parsed = JSON.parse(result.stdout);
    // Windows PowerShell 5.1 sometimes wraps an array as {value, Count}.
    const list = [parsed.list?.value ?? parsed.list ?? []].flat().filter(Boolean);
    const portOwner = parsed.known ? (Number.isInteger(parsed.owner) && parsed.owner > 0 ? parsed.owner : null) : undefined;
    return {inspected: true, ...classifyGateway({list, supervisorPid, portOwner, gatewayDir: config.gatewayDir})};
  } catch { return {inspected: false}; }
}

/** Stops the supervisor's child or an orphan, after checking again right before that it still is one. */
function stopGatewayProxy(config, pid, role) {
  const now = inspectGateway(config);
  if ((role === 'child' ? now.proxy?.pid : now.orphan?.pid) !== pid) return false;
  try { process.kill(pid); return true; } catch { return false; }
}

const runtimeLog = gatewayDir => path.join(gatewayDir, 'runtime.log');
function logSize(gatewayDir) {
  try { return statSync(runtimeLog(gatewayDir)).size; } catch { return 0; }
}
function readLogSince(gatewayDir, offset) {
  try {
    const bytes = readFileSync(runtimeLog(gatewayDir));
    // The supervisor empties the log past ~1 MB: then everything in it is new.
    return (bytes.length < offset ? bytes : bytes.subarray(offset)).toString('utf8');
  } catch { return ''; }
}

async function waitHealthy({config, secret, oldPid, logOffset, baselineEngines}) {
  const deadline = Date.now() + config.healthTimeoutMs;
  let verdict = {ok: false, reason: 'not-checked'}, stablePid, stableSince = 0;
  while (Date.now() < deadline) {
    const {proxy, portOwner} = inspectGateway(config);
    const ready = readyEngines(readLogSince(config.gatewayDir, logOffset));
    const probe = proxy && ready ? await probeGateway(config.port, secret) : undefined;
    verdict = healthVerdict({oldPid, pid: proxy?.pid, portOwner, ready, baselineEngines, probe});
    if (verdict.ok) {
      // Healthy twice, 5 s apart, on the same process: not a process that answers once and then crashes.
      if (stablePid === proxy.pid && Date.now() - stableSince >= 5000) return verdict;
      if (stablePid !== proxy.pid) { stablePid = proxy.pid; stableSince = Date.now(); }
    } else stablePid = undefined;
    await sleep(1500);
  }
  return verdict;
}

/** Stops the gateway's own child (and an orphan on the port, if one appeared) so the supervisor starts the files now on disk. */
function restartProxy(config, pid) {
  const killed = pid !== undefined && stopGatewayProxy(config, pid, 'child');
  const {orphan} = inspectGateway(config);
  if (orphan) stopGatewayProxy(config, orphan.pid, 'orphan');
  return killed;
}

async function rollBack({config, secret, backupDir, preUpdatePid, baselineEngines, restart}) {
  restoreFiles(backupDir, config.gatewayDir);
  const {proxy, portOwner} = inspectGateway(config);
  if (!restart && proxy?.pid === preUpdatePid) {
    const probe = await probeGateway(config.port, secret);
    return probe.ok && portOwner !== null ? {ok: true, reason: 'old-process-kept'} : {ok: false, reason: `probe:${probe.detail}`};
  }
  const logOffset = logSize(config.gatewayDir);
  restartProxy(config, proxy?.pid);
  return waitHealthy({config, secret, oldPid: proxy?.pid, logOffset, baselineEngines});
}

/**
 * An orphaned gateway proxy holds the port while the live supervisor's child crash-loops on EADDRINUSE: stop the
 * orphan so the supervisor's next child (the files on disk) takes the port. Left alone when no supervisor runs.
 */
async function stopOrphan({config, secret, gateway}) {
  if (!gateway.supervisor) return {ok: false, reason: 'no-live-supervisor'};
  const logOffset = logSize(config.gatewayDir);
  if (!stopGatewayProxy(config, gateway.orphan.pid, 'orphan')) return {ok: false, reason: 'stop-failed'};
  // The orphan may be an older version: no engine comparison, only a healthy child of the supervisor on the port.
  const verdict = await waitHealthy({config, secret, oldPid: gateway.orphan.pid, logOffset, baselineEngines: undefined});
  return verdict.ok ? {ok: true, reason: 'stopped'} : {ok: false, reason: verdict.reason};
}

// ---------------------------------------------------------------------------------------------------------------
// Run

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

function acquireLock(file) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = openSync(file, 'wx');
      writeSync(handle, JSON.stringify({pid: process.pid, at: Date.now()}));
      closeSync(handle);
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let holder;
      try { holder = JSON.parse(readFileSync(file, 'utf8')); } catch { /* unreadable: stale */ }
      if (lockHeld(holder, Date.now(), pidAlive)) return false;
      rmSync(file, {force: true});
    }
  }
  return false;
}

function releaseLock(file) {
  try {
    if (JSON.parse(readFileSync(file, 'utf8')).pid === process.pid) unlinkSync(file);
  } catch { /* already gone */ }
}

function writeLog(file, line, max = 256 * 1024) {
  try {
    if (existsSync(file) && statSync(file).size > max) writeFileSync(file, trimLog(readFileSync(file, 'utf8'), max / 2));
    appendFileSync(file, line + '\n');
  } catch { /* the log must never break a run */ }
}

function readState(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; }
}

function writeState(file, state) {
  writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2) + '\n');
  renameWithRetry(`${file}.tmp`, file);
}

const short = revision => revision ? revision.slice(0, 7) : '-';
const oneLine = text => String(text).replace(/\s+/g, ' ').slice(0, 300);

export async function run({dryRun = false, allowHostShrink = false, config = settings()} = {}) {
  const started = Date.now();
  mkdirSync(config.homeDir, {recursive: true});
  const logFile = path.join(config.homeDir, 'atlas-gateway-autoupdate.log');
  const lockFile = path.join(config.homeDir, 'atlas-gateway-autoupdate.lock');
  const stateFile = path.join(config.homeDir, 'state.json');
  const candidateDir = path.join(config.gatewayDir, candidateFolder);
  const fields = {mode: dryRun ? 'dry-run' : 'apply'};
  const say = text => { if (dryRun) process.stdout.write(text + '\n'); };
  const finish = (result, code) => {
    const extra = Object.entries(fields).map(([key, value]) => `${key}=${value}`).join(' ');
    writeLog(logFile, `${new Date().toISOString()} ${extra} result=${oneLine(result)} ms=${Date.now() - started}`);
    if (dryRun) say(`result: ${result}`);
    return code;
  };
  if (!acquireLock(lockFile)) return finish('locked', 0);
  try {
    if (!existsSync(path.join(config.gatewayDir, 'importer-proxy-server.mjs'))) return finish(`error:no gateway at ${config.gatewayDir}`, 1);
    const secret = readSecret(config.gatewayDir);
    // An orphan on the gateway port makes every restart, and so every update, ineffective: that is fixed first.
    const gateway = inspectGateway(config);
    say(`gateway: supervisor ${gateway.supervisor?.pid ?? '-'}, child ${gateway.proxy?.pid ?? `-(${gateway.proxies ?? '?'})`}, port ${config.port} owner ${gateway.portOwner ?? (gateway.portOwner === null ? 'none' : 'unknown')}`);
    if (gateway.orphan) {
      fields.orphan = gateway.orphan.pid;
      if (dryRun) say(`orphaned importer-proxy-server.mjs (PID ${gateway.orphan.pid}) holds the port: a real run stops it`);
      else {
        const stopped = await stopOrphan({config, secret, gateway});
        fields.orphan = `${gateway.orphan.pid}:${stopped.reason}`;
        if (!stopped.ok) return finish('error:orphan-holds-gateway-port', 1);
      }
    } else if (gateway.foreignOwner) fields.port = `other-${gateway.foreignOwner}`;
    ensureClone(config.sourceDir, config.repository);
    const {main, mainTime} = fetchMain(config.sourceDir);
    fields.main = short(main);
    const production = await readProduction(config.revisionUrl);
    fields.prod = production.state === 'revision' ? short(production.revision) : `${production.state}(${production.detail})`;
    const relation = production.state === 'revision' ? relationToMain(config.sourceDir, production.revision, main) : undefined;
    const decision = decideTarget({main, mainTime, production, relation, now: Date.now(), fallbackDelayMs: config.fallbackDelayMs});
    say(`main ${main} (${new Date(mainTime).toISOString()}), production ${fields.prod}`);
    if (decision.wait) {
      if (!dryRun) return finish(`wait:${decision.wait}`, 0);
      say(`a real run would wait (${decision.wait}); showing what main would change`);
    } else say(`target ${decision.target} (${decision.basis})`);
    const target = decision.target ?? main;
    fields.target = short(target);
    checkout(config.sourceDir, target);

    const dependencies = dependencyChange(
      existsSync(path.join(config.gatewayDir, 'package.json')) ? readFileSync(path.join(config.gatewayDir, 'package.json'), 'utf8') : '',
      readFileSync(path.join(config.sourceDir, 'deploy', 'upcloud', 'package.json'), 'utf8'),
    );
    if (dependencies) {
      say(`dependencies differ: ${dependencies}`);
      return finish(`blocked:needs manual npm install (${dependencies})`, dryRun ? 0 : 1);
    }

    buildCandidate(config.sourceDir, candidateDir);
    const candidate = readFiles(candidateDir), live = readFiles(config.gatewayDir);
    const changes = diffFiles(candidate, live);
    const changed = changedFiles(changes);
    const restart = needsRestart(changes);
    const check = validateCandidate({files: candidate, liveHosts: parseJson(live.get(hostsFile)), allowHostShrink, maxShrink: config.maxHostShrink});
    fields.hosts = `${check.hosts.count}(+${check.hosts.added.length}/-${check.hosts.removed.length})`;
    for (const item of changes) say(`  ${item.name.padEnd(28)} ${item.change}`);
    if (check.hosts.added.length || check.hosts.removed.length) {
      say(`hosts ${check.hosts.count}: +${check.hosts.added.join(' +') || '0'} -${check.hosts.removed.join(' -') || '0'}`);
    }
    const hints = hintChanges(parseJson(live.get(hintsFile)), parseJson(candidate.get(hintsFile)));
    if (hints.added.length || hints.removed.length || hints.changed.length) {
      say(`hints ${hints.count}: added ${hints.added.join(' ') || '-'}; removed ${hints.removed.join(' ') || '-'}; changed ${hints.changed.join(' ') || '-'}`);
    }
    if (!changed.length) return finish('up-to-date', 0);
    fields.files = changed.join(',');

    const errors = [...check.errors, ...syntaxErrors(candidateDir)];
    if (!errors.length) {
      const smoked = smokeCandidate(candidateDir);
      if (!smoked.ok) errors.push(`smoke:${smoked.detail}`);
    }
    if (dryRun) {
      say(errors.length ? `validation failed: ${errors.join(', ')}` : 'validation and candidate smoke test passed');
      say(restart ? 'a real run would swap these files and restart importer-proxy-server.mjs' : 'a real run would swap these files without a restart (line endings only)');
      return finish(errors.length ? `dry-run:invalid:${errors.join(',')}` : `dry-run:would-update${restart ? '' : '-no-restart'}`, 0);
    }
    if (errors.length) return finish(`invalid:${errors.join(',')}`, 1);

    const hash = candidateHash(candidate);
    const state = readState(stateFile);
    if (recentFailure(state.lastFailure, hash, Date.now(), config.failureCooldownMs)) return finish('skip:same-candidate-failed-recently', 0);

    const before = inspectGateway(config);
    if (!before.inspected) return finish('skip:cannot-list-processes', 0);
    if (!before.supervisor) return finish('skip:supervisor-not-running', 0);
    if (!before.proxy) return finish(`skip:proxy-processes-${before.proxies ?? 0}`, 0);
    if (before.portOwner !== undefined && before.portOwner !== before.proxy.pid) return finish(`skip:port-owner-${before.portOwner ?? 'none'}`, 0);
    const preProbe = await probeGateway(config.port, secret);
    if (!preProbe.ok) return finish(`skip:gateway-unhealthy-before-update:${preProbe.detail}`, 0);
    const baselineEngines = readyEngines(readLogSince(config.gatewayDir, 0));

    const label = `${new Date().toISOString().replace(/[:.]/g, '-')}-${short(target)}`;
    const backupRoot = path.join(config.homeDir, 'backups');
    const backupDir = backupFiles(config.gatewayDir, path.join(backupRoot, label), changed, {revision: target, replacedAt: new Date().toISOString()});
    fields.backup = label;
    const logOffset = logSize(config.gatewayDir);
    try {
      swapFiles(candidateDir, config.gatewayDir, changed);
    } catch (error) {
      // A half-done swap is undone before anything restarts.
      try { restoreFiles(backupDir, config.gatewayDir); } catch { return finish(`ROLLBACK-FAILED:swap:${error.message}`, 2); }
      return finish(`error:swap:${error.message}`, 1);
    }
    pruneBackups(backupRoot, config.keepBackups);

    if (!restart) {
      writeState(stateFile, {...state, lastApplied: {revision: target, hash, at: Date.now()}});
      return finish('updated-line-endings-only', 0);
    }
    let verdict;
    try {
      if (!restartProxy(config, before.proxy.pid)) fields.kill = 'failed';
      verdict = await waitHealthy({config, secret, oldPid: before.proxy.pid, logOffset, baselineEngines});
    } catch (error) {
      verdict = {ok: false, reason: `error:${oneLine(error?.message ?? error)}`};
    }
    const plan = rollbackPlan(verdict);
    if (!plan.rollback) {
      writeState(stateFile, {...state, lastApplied: {revision: target, hash, at: Date.now()}});
      return finish('updated', 0);
    }
    fields.health = verdict.reason;
    let restored;
    try {
      restored = await rollBack({config, secret, backupDir, preUpdatePid: before.proxy.pid, baselineEngines, restart: plan.restart});
    } catch (error) {
      restored = {ok: false, reason: `error:${oneLine(error?.message ?? error)}`};
    }
    writeState(stateFile, {...state, lastFailure: {revision: target, hash, at: Date.now(), reason: verdict.reason}});
    return restored.ok ? finish('rolled-back', 1) : finish(`ROLLBACK-FAILED:${restored.reason}`, 2);
  } catch (error) {
    return finish(`error:${error?.message ?? error}`, 1);
  } finally {
    rmSync(candidateDir, {recursive: true, force: true});
    releaseLock(lockFile);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Windows task

function xmlEscape(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function install(config) {
  if (process.platform !== 'win32') throw new Error('--install is for the Windows gateway PC');
  mkdirSync(config.homeDir, {recursive: true});
  const script = path.join(config.homeDir, 'gateway-autoupdate.mjs');
  if (path.resolve(fileURLToPath(import.meta.url)) !== path.resolve(script)) copyFileSync(fileURLToPath(import.meta.url), script);
  const vbs = path.join(config.homeDir, 'run-hidden.vbs');
  // Hidden window; the task waits for node to finish, so "IgnoreNew" also prevents overlapping runs.
  writeFileSync(vbs, [
    'Set shell = CreateObject("WScript.Shell")',
    `WScript.Quit shell.Run("""${process.execPath}"" ""${script}""", 0, True)`,
    '',
  ].join('\r\n'));
  const start = new Date(Date.now() + 60_000);
  const local = new Date(start.getTime() - start.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  const user = `${process.env.USERDOMAIN ?? os.hostname()}\\${process.env.USERNAME ?? os.userInfo().username}`;
  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Atlas: updates the Tashkent import gateway files from GitHub main once production runs them (deploy/upcloud/gateway-autoupdate.mjs).</Description>
    <URI>\\${taskName}</URI>
  </RegistrationInfo>
  <Principals>
    <Principal id="Author">
      <UserId>${xmlEscape(user)}</UserId>
      <LogonType>InteractiveToken</LogonType>
    </Principal>
  </Principals>
  <Settings>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT30M</ExecutionTimeLimit>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <StartWhenAvailable>true</StartWhenAvailable>
    <UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>
  </Settings>
  <Triggers>
    <TimeTrigger>
      <StartBoundary>${local}</StartBoundary>
      <Repetition>
        <Interval>PT10M</Interval>
        <Duration>P3650D</Duration>
        <StopAtDurationEnd>true</StopAtDurationEnd>
      </Repetition>
    </TimeTrigger>
  </Triggers>
  <Actions Context="Author">
    <Exec>
      <Command>C:\\Windows\\System32\\wscript.exe</Command>
      <Arguments>//B //Nologo "${xmlEscape(vbs)}"</Arguments>
    </Exec>
  </Actions>
</Task>
`;
  const xmlFile = path.join(config.homeDir, 'task.xml');
  writeFileSync(xmlFile, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml.replace(/\n/g, '\r\n'), 'utf16le')]));
  const result = spawnSync('schtasks.exe', ['/Create', '/TN', taskName, '/XML', xmlFile, '/F'], {encoding: 'utf8', windowsHide: true});
  rmSync(xmlFile, {force: true});
  if (result.status !== 0) throw new Error(`schtasks /Create failed: ${(result.stderr || result.stdout).trim()}`);
  process.stdout.write(`installed: task "${taskName}" every 10 min, ${script}\n`);
}

function uninstall(config) {
  const result = spawnSync('schtasks.exe', ['/Delete', '/TN', taskName, '/F'], {encoding: 'utf8', windowsHide: true});
  for (const name of ['gateway-autoupdate.mjs', 'run-hidden.vbs']) rmSync(path.join(config.homeDir, name), {force: true});
  process.stdout.write(`${result.status === 0 ? 'removed' : 'no'} task "${taskName}"; log, state and backups kept in ${config.homeDir}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--smoke') {
    // No process.exit(): on Windows it can abort in libuv while fetch sockets are still closing (src\win\async.c).
    smoke(args[1]).then(() => { process.stdout.write('smoke ok\n'); }, error => { process.stdout.write(`${error?.message ?? error}\n`); process.exitCode = 1; });
  } else if (args.includes('--install')) install(settings());
  else if (args.includes('--uninstall')) uninstall(settings());
  else if (args.some(arg => !['--dry-run', '--allow-host-shrink'].includes(arg))) {
    process.stderr.write('usage: gateway-autoupdate.mjs [--dry-run] [--allow-host-shrink] | --install | --uninstall\n');
    process.exitCode = 64;
  } else {
    process.exitCode = await run({dryRun: args.includes('--dry-run'), allowHostShrink: args.includes('--allow-host-shrink')});
  }
}
