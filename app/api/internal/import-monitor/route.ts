import {env} from 'cloudflare:workers';
import {failure, HttpError, json} from '@/lib/market/server';
import {apiErrorMessage, requestLocale} from '@/lib/market/i18n';
import {importMonitorPath, isAuthorizedCatalogRefresh} from '@/lib/market/catalog-refresh-auth';
import {probeGateway, recordGatewayProbe, sendDailyDigest} from '@/lib/market/import-monitor';
import {importMonitorLive, monitorDeps} from '@/lib/market/import-monitor-server';

/**
 * Called every 10 minutes by the VPS timer (deploy/vps/atlas-import-monitor.timer), signed with its own ATLAS_IMPORT_MONITOR_SECRET
 * (the same scheme as the catalog refresh, bound to this path).
 * Checks the gateway (retry on failure, confirm recovery across runs) and sends the 10:00 Tashkent summary once a day.
 */
export async function POST(request: Request) {
  try {
    if (!await isAuthorizedCatalogRefresh(request, (env as unknown as {ATLAS_IMPORT_MONITOR_SECRET?: string}).ATLAS_IMPORT_MONITOR_SECRET, Date.now(), importMonitorPath)) throw new HttpError(401, 'Недопустимый запрос мониторинга.');
    if (!importMonitorLive(request)) return json({ok: true, live: false});
    const deps = monitorDeps();
    const endpoint = (env as unknown as {ATLAS_TASHKENT_PROXY_URL?: string}).ATLAS_TASHKENT_PROXY_URL?.trim() ?? '';
    const probe = await probeGateway(endpoint);
    const gateway = await recordGatewayProbe(deps, probe);
    const digest = await sendDailyDigest(deps);
    return json({ok: true, live: true, gateway, status: probe.status, ms: probe.ms, attempts: probe.attempts, digest});
  } catch (error) {
    return failure(error, request);
  }
}

export async function GET(request: Request) {
  const locale = requestLocale(request);
  return json({error: locale === 'ru' ? 'Используйте защищённый POST-запрос.' : apiErrorMessage(405, locale)}, 405);
}
