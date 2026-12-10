import {exportOrdersCsv} from '@/lib/market/orders-export';
import {database,failure,HttpError,identity,requirePermission,recordAudit} from '@/lib/market/server';

const operatingTables = ['market_accounts', 'market_customers', 'market_order_records', 'market_order_fee_lines',
  'market_order_events', 'market_legal_consents', 'market_staff_directory', 'market_audit_events',
  'market_identity_documents', 'market_order_documents', 'market_settings'];
const accountingTables = ['market_order_finance', 'market_ledger_entries', 'market_promo_codes',
  'market_promo_redemptions', 'market_vat_scenarios'];

async function checksumOf(payload: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function downloadOrders(request: Request, user: Awaited<ReturnType<typeof identity>>) {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  if ((site && site !== 'same-origin' && site !== 'none') || (origin && origin !== new URL(request.url).origin)) {
    throw new HttpError(403, 'err_2');
  }
  const {payload, count} = await exportOrdersCsv(database());
  const checksum = await checksumOf(payload);
  await recordAudit(user, 'backup.orders.export', 'system', undefined, { records: count, checksum });
  return new Response(payload, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="atlas-orders-${new Date().toISOString().slice(0,10)}.csv"`,
    'Cache-Control': 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Atlas-Checksum': checksum,
  } });
}

// Account, operations and finance tables for the administrator. The VPS backup covers the whole database and private objects.
export async function GET(request: Request) {
  try {
    const user = await identity();
    await requirePermission(user, 'system.manage');
    const scopes = new URL(request.url).searchParams.getAll('scope');
    if (scopes.length) {
      if (scopes.length !== 1 || scopes[0] !== 'orders') throw new HttpError(400, 'err_7');
      return await downloadOrders(request, user);
    }
    const db = database();
    const available = await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name: string}>();
    const availableNames = new Set(available.results.map(row => row.name));
    const missingAccountingTables = accountingTables.filter(table => !availableNames.has(table));
    const tables = [...operatingTables, ...accountingTables.filter(table => availableNames.has(table))];
    // The one batch keeps the selected data tables at a consistent point in time.
    // market_settings also stores the catalog in chunk rows, one set per catalog version (a day of retired versions is
    // kept for readers): the export takes the current version's chunks only. All versions together were 418 MB on
    // 10.12.2026, more than this 2 GB process can turn into one JSON answer.
    const result = await db.batch(tables.map(table => db.prepare(table === 'market_settings'
      ? `SELECT * FROM market_settings WHERE key NOT GLOB 'catalog.chunk.*' OR key IN (SELECT value FROM json_each((SELECT CASE WHEN json_valid(value) THEN value ELSE '{"chunks":[]}' END FROM market_settings WHERE key='catalog'),'$.chunks'))`
      : `SELECT * FROM ${table}`)));
    const data = Object.fromEntries(tables.map((table, index) => [table, result[index].results]));
    const count = result.reduce((sum, row) => sum + row.results.length, 0);
    const createdAt = Date.now();
    const payload = JSON.stringify({format: 'atlas-backup-v1', scope: 'selected-d1-tables', filesIncluded: false, createdAt, missingAccountingTables, tables: data});
    const checksum = await checksumOf(payload);
    await db.prepare('INSERT INTO market_backup_exports (id,requested_by,record_count,checksum,created_at) VALUES (?,?,?,?,?)')
      .bind(crypto.randomUUID(), user.userId, count, checksum, createdAt).run();
    await recordAudit(user, 'backup.export', 'system', undefined, { records: count, checksum, missingAccountingTables });
    return new Response(payload, { headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="atlas-backup-${new Date(createdAt).toISOString().slice(0,10)}.json"`,
      'Cache-Control': 'private, no-store',
      'X-Atlas-Checksum': checksum,
    } });
  } catch (error) { return failure(error, request); }
}
