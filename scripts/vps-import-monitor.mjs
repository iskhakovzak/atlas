import {importMonitorPath} from '../lib/market/catalog-refresh-auth.ts';
import {runtimeSecret, signedInternalRequest} from './vps-internal-job.mjs';

// Every 10 minutes (deploy/vps/atlas-import-monitor.timer): the site probes the import gateway, tells the owner in
// Telegram when it goes down or comes back, and sends the 10:00 Tashkent summary once a day. The call is signed with
// ATLAS_IMPORT_MONITOR_SECRET and asks as the public site, because only the live site sends Telegram messages.
const states = new Set(['up', 'down', 'recovering', 'not-configured', 'early', 'sent', 'sent-now']);
const word = value => (states.has(value) ? value : 'other');
let stage = 'configuration';
try {
  const secret = runtimeSecret('ATLAS_IMPORT_MONITOR_SECRET');
  stage = 'request';
  const response = await signedInternalRequest(importMonitorPath, secret, {timeoutMs: 50_000, publicSite: true});
  stage = 'http_' + response.status;
  if (!response.ok) { await response.body?.cancel(); throw new Error('Import monitor rejected'); }
  stage = 'response';
  const body = await response.json();
  if (body?.ok !== true) throw new Error('Unexpected answer');
  console.log(JSON.stringify({event: 'atlas_import_monitor', outcome: 'success', live: body.live === true,
    ...(body.live ? {gateway: word(body.gateway), status: Number.isSafeInteger(body.status) ? body.status : 0,
      ms: Number.isSafeInteger(body.ms) ? body.ms : 0, attempts: Number.isSafeInteger(body.attempts) ? body.attempts : 0, digest: word(body.digest)} : {})}));
} catch {
  console.error(JSON.stringify({event: 'atlas_import_monitor', outcome: 'failure', stage}));
  process.exitCode = 1;
}
