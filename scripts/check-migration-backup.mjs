import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Never print row contents: account and identity tables contain private information.
const legacyTables = Object.freeze([
  'market_accounts','market_audit_events','market_auth_challenges','market_auth_links',
  'market_auth_sessions','market_auth_tokens','market_backup_exports','market_customer_notes',
  'market_customers','market_identity_documents','market_import_cache','market_import_outcomes',
  'market_ledger_entries','market_legal_consents','market_operational_errors','market_order_documents',
  'market_order_events','market_order_fee_lines','market_order_finance','market_order_records',
  'market_provider_jobs','market_push_subscriptions','market_rate_limits','market_settings',
  'market_staff_directory','market_web_vitals',
]);
// Every table the SQL migrations create (tests/migration-backup-check.test.mjs compares with drizzle/*.sql).
export const requiredTables = Object.freeze([
  ...legacyTables, 'market_promo_codes', 'market_promo_redemptions', 'market_vat_scenarios',
  // 0021–0027: Telegram checkout and support, customer activity and shopping analytics.
  'market_order_requests', 'market_telegram_invites', 'market_telegram_dialogs', 'market_telegram_messages',
  'market_telegram_outbox', 'market_customer_activity', 'market_telegram_tickets', 'market_telegram_prompts',
  'market_telegram_preferences', 'market_customer_engagement', 'market_telegram_contacts',
  'market_telegram_order_notice_queue',
  // 0028 adds columns to market_order_finance only. 0029–0030: customer catalog signals and catalog check records.
  'market_catalog_customer_links', 'market_catalog_availability_reports', 'market_catalog_checks',
]);

export function inspectBackup(backup) {
  const tables = backup && typeof backup === 'object' && backup.tables && typeof backup.tables === 'object' ? backup.tables : {};
  const legacy = backup?.format === 'atlas-backup-v1' && backup.scope === undefined;
  const expectedTables = legacy ? legacyTables : requiredTables;
  const missing = expectedTables.filter(name => !Object.hasOwn(tables, name));
  const invalid = expectedTables.filter(name => Object.hasOwn(tables, name) && !Array.isArray(tables[name]));
  // The built-in administrator export deliberately carries only selected tables and no private file contents.
  const partial = backup?.scope === 'selected-d1-tables';
  return {missing, invalid, legacy, partial, tablesComplete: !partial && missing.length === 0 && invalid.length === 0};
}

async function main() {
  const [file, expectedHash] = process.argv.slice(2);
  if (!file || !expectedHash || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
    console.error('Usage: node scripts/check-migration-backup.mjs <backup.json> <expected-sha256>');
    process.exitCode = 2; return;
  }
  const bytes = await readFile(file);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expectedHash.toLowerCase()) { console.error('Checksum mismatch.'); process.exitCode = 1; return; }
  const result = inspectBackup(JSON.parse(bytes.toString('utf8')));
  console.log(JSON.stringify({checksum: 'verified', ...result, filesVerified: false}));
  // A complete table list alone never confirms R2 files, consistency, or a successful restore.
  if (!result.tablesComplete) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('Cannot read or parse backup.'); process.exitCode = 1; });
}
