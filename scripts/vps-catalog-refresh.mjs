import {catalogRefreshPath} from '../lib/market/catalog-refresh-auth.ts';
import {normalizeCatalogRefreshSummary} from '../lib/market/catalog-refresh-client.mjs';
import {count, runtimeSecret, signedInternalRequest} from './vps-internal-job.mjs';

// Hourly (deploy/vps/atlas-catalog-refresh.timer): due catalog checks, Bright Data jobs into the books and a batch of
// old passport scans. The two-minute stock job holds the same lease for up to ~100 s, so a busy answer (409) is
// retried every 15 s for up to three minutes. The journal gets counts and statuses only.
const retryMs = 15_000, attempts = 12;
let stage = 'configuration';
try {
  const secret = runtimeSecret('ATLAS_CATALOG_REFRESH_SECRET');
  for (let attempt = 1; ; attempt++) {
    stage = 'request';
    const response = await signedInternalRequest(catalogRefreshPath, secret, {timeoutMs: 200_000});
    if (response.status === 409 && attempt < attempts) {
      await response.body?.cancel();
      await new Promise(resolve => setTimeout(resolve, retryMs));
      continue;
    }
    stage = 'http_' + response.status;
    if (!response.ok) { await response.body?.cancel(); throw new Error('Catalog refresh rejected'); }
    stage = 'response';
    const body = await response.json();
    console.log(JSON.stringify({
      event: 'atlas_catalog_refresh', outcome: 'success', attempts: attempt, ...normalizeCatalogRefreshSummary(body),
      providerEntries: count(body.providerEntries), passportScansRemoved: count(body.passportScansRemoved),
      retiredChunksRemoved: count(body.retiredChunksRemoved),
    }));
    break;
  }
} catch {
  console.error(JSON.stringify({event: 'atlas_catalog_refresh', outcome: 'failure', stage}));
  process.exitCode = 1;
}
