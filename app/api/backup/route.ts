import {database,failure,identity,requirePermission,recordAudit} from '@/lib/market/server';

const operatingTables = ['market_accounts', 'market_customers', 'market_order_records', 'market_order_fee_lines',
  'market_order_events', 'market_legal_consents', 'market_staff_directory', 'market_audit_events',
  'market_identity_documents', 'market_order_documents', 'market_settings'];
const accountingTables = ['market_order_finance', 'market_ledger_entries', 'market_promo_codes',
  'market_promo_redemptions', 'market_vat_scenarios'];

// Account, operations and finance tables for the administrator. The VPS backup covers the whole database and private objects.
export async function GET(request: Request) {
  try {
    const user = await identity();
    await requirePermission(user, 'system.manage');
    const db = database();
    const available = await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name: string}>();
    const availableNames = new Set(available.results.map(row => row.name));
    const missingAccountingTables = accountingTables.filter(table => !availableNames.has(table));
    const tables = [...operatingTables, ...accountingTables.filter(table => availableNames.has(table))];
    // The one batch keeps the selected data tables at a consistent point in time.
    const result = await db.batch(tables.map(table => db.prepare(`SELECT * FROM ${table}`)));
    const data = Object.fromEntries(tables.map((table, index) => [table, result[index].results]));
    const count = result.reduce((sum, row) => sum + row.results.length, 0);
    const createdAt = Date.now();
    const payload = JSON.stringify({format: 'atlas-backup-v1', scope: 'selected-d1-tables', filesIncluded: false, createdAt, missingAccountingTables, tables: data});
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    const checksum = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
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
