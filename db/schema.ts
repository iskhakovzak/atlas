import {sql} from 'drizzle-orm';
import {sqliteTable,text,integer,real,index,uniqueIndex,primaryKey,check,unique} from 'drizzle-orm/sqlite-core';
export const accounts=sqliteTable('market_accounts',{userId:text('user_id').primaryKey(),name:text('name').notNull(),state:text('state').notNull(),revision:integer('revision').notNull().default(0),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()},table=>[index('idx_market_accounts_updated').on(table.updatedAt)]);
export const limits=sqliteTable('market_rate_limits',{key:text('key').primaryKey(),count:integer('count').notNull(),expiresAt:integer('expires_at').notNull()},table=>[index('idx_market_rate_limits_expires').on(table.expiresAt)]);
export const settings=sqliteTable('market_settings',{key:text('key').primaryKey(),value:text('value').notNull(),updatedAt:integer('updated_at').notNull(),updatedBy:text('updated_by').notNull()});
export const importCache=sqliteTable('market_import_cache',{url:text('url').primaryKey(),payload:text('payload').notNull(),expiresAt:integer('expires_at').notNull(),updatedAt:integer('updated_at').notNull()},table=>[index('idx_market_import_cache_expires').on(table.expiresAt)]);
export const identityDocuments=sqliteTable('market_identity_documents',{id:text('id').primaryKey(),userId:text('user_id').notNull(),objectKey:text('object_key').notNull(),filename:text('filename').notNull(),contentType:text('content_type').notNull(),size:integer('size').notNull(),status:text('status').notNull().default('uploaded'),confirmedData:text('confirmed_data'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()},table=>[index('idx_market_identity_documents_user_created').on(table.userId,table.createdAt)]);

export const customers=sqliteTable('market_customers',{
 id:text('id').primaryKey(),email:text('email').notNull(),name:text('name').notNull(),phone:text('phone'),locale:text('locale').notNull().default('ru'),status:text('status').notNull().default('active'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),
},table=>[uniqueIndex('idx_market_customers_email').on(table.email),index('idx_market_customers_status_updated').on(table.status,table.updatedAt)]);

export const orderRecords=sqliteTable('market_order_records',{
 id:text('id').primaryKey(),customerId:text('customer_id').notNull(),status:text('status').notNull(),sourceStore:text('source_store'),sourceUrl:text('source_url'),currency:text('currency').notNull().default('UZS'),total:integer('total').notNull().default(0),assignedRole:text('assigned_role'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),
},table=>[index('idx_market_order_records_customer_created').on(table.customerId,table.createdAt),index('idx_market_order_records_status_updated').on(table.status,table.updatedAt)]);

export const orderFeeLines=sqliteTable('market_order_fee_lines',{
 id:text('id').primaryKey(),orderId:text('order_id').notNull(),kind:text('kind').notNull(),label:text('label').notNull(),amount:integer('amount').notNull(),currency:text('currency').notNull().default('UZS'),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_order_fee_lines_order').on(table.orderId)]);

export const orderEvents=sqliteTable('market_order_events',{
 id:text('id').primaryKey(),orderId:text('order_id').notNull(),actorId:text('actor_id'),eventType:text('event_type').notNull(),payload:text('payload'),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_order_events_order_created').on(table.orderId,table.createdAt)]);

export const staffDirectory=sqliteTable('market_staff_directory',{
 id:text('id').primaryKey(),email:text('email').notNull(),displayName:text('display_name').notNull(),role:text('role').notNull(),status:text('status').notNull().default('invited'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),
},table=>[uniqueIndex('idx_market_staff_directory_email').on(table.email),index('idx_market_staff_directory_status_role').on(table.status,table.role)]);

export const auditEvents=sqliteTable('market_audit_events',{
 id:text('id').primaryKey(),actorId:text('actor_id').notNull(),actorEmail:text('actor_email').notNull(),action:text('action').notNull(),entityType:text('entity_type').notNull(),entityId:text('entity_id'),details:text('details'),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_audit_events_created').on(table.createdAt),index('idx_market_audit_events_entity_created').on(table.entityType,table.entityId,table.createdAt),index('idx_market_audit_events_actor_created').on(table.actorEmail,table.createdAt),index('idx_market_audit_events_type_created').on(table.entityType,table.createdAt)]);

export const legalConsents=sqliteTable('market_legal_consents',{
 id:text('id').primaryKey(),customerId:text('customer_id').notNull(),documentKey:text('document_key').notNull(),documentVersion:text('document_version').notNull(),acceptedAt:integer('accepted_at').notNull(),
},table=>[uniqueIndex('idx_market_legal_consents_customer_document_version').on(table.customerId,table.documentKey,table.documentVersion)]);

export const orderDocuments=sqliteTable('market_order_documents',{
 id:text('id').primaryKey(),orderId:text('order_id').notNull(),customerId:text('customer_id').notNull(),kind:text('kind').notNull(),objectKey:text('object_key').notNull(),filename:text('filename').notNull(),contentType:text('content_type').notNull(),size:integer('size').notNull(),uploadedBy:text('uploaded_by').notNull(),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_order_documents_customer_created').on(table.customerId,table.createdAt),index('idx_market_order_documents_order_created').on(table.orderId,table.createdAt)]);

export const operationalErrors=sqliteTable('market_operational_errors',{
 id:text('id').primaryKey(),area:text('area').notNull(),message:text('message').notNull(),details:text('details'),createdAt:integer('created_at').notNull(),resolvedAt:integer('resolved_at'),
},table=>[index('idx_market_operational_errors_created').on(table.createdAt),index('idx_market_operational_errors_open').on(table.resolvedAt,table.createdAt),index('idx_market_operational_errors_problem').on(table.area,table.message,table.createdAt)]);

// Session IDs are SHA-256 hashes of the cookie token; the raw token is never stored.
export const authSessions=sqliteTable('market_auth_sessions',{
 id:text('id').primaryKey(),userId:text('user_id').notNull(),method:text('method').notNull(),email:text('email'),displayName:text('display_name').notNull(),contact:text('contact').notNull(),createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),
},table=>[index('idx_market_auth_sessions_user').on(table.userId),index('idx_market_auth_sessions_expires').on(table.expiresAt),index('idx_market_auth_sessions_email').on(table.email)]);

// One-time sign-in challenges: hashed email/SMS codes, or Google OAuth state with its PKCE verifier.
export const authChallenges=sqliteTable('market_auth_challenges',{
 id:text('id').primaryKey(),kind:text('kind').notNull(),target:text('target').notNull(),secret:text('secret').notNull(),attempts:integer('attempts').notNull().default(0),returnTo:text('return_to'),createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),
},table=>[index('idx_market_auth_challenges_expires').on(table.expiresAt)]);

// Extra sign-in methods attached to an account: signing in as `subject` ("tg:123", "phone:+998…", "email:…")
// opens the account `user_id`. An account's own first method has no row here.
export const authLinks=sqliteTable('market_auth_links',{
 subject:text('subject').primaryKey(),userId:text('user_id').notNull(),method:text('method').notNull(),contact:text('contact').notNull(),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_auth_links_user').on(table.userId)]);

// Refresh tokens from sign-in providers (Apple), sealed with a key from ATLAS_AUTH_SECRET; revoked and deleted with the account.
export const authTokens=sqliteTable('market_auth_tokens',{
 subject:text('subject').primaryKey(),userId:text('user_id').notNull(),provider:text('provider').notNull(),clientId:text('client_id').notNull(),token:text('token').notNull(),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_auth_tokens_user').on(table.userId)]);

// Accounting (lib/market/finance.ts). One money movement per row, in soum; rows are voided, never deleted.
export const ledgerEntries=sqliteTable('market_ledger_entries',{
 id:text('id').primaryKey(),kind:text('kind').notNull(),amountUzs:integer('amount_uzs').notNull(),originalAmount:real('original_amount'),originalCurrency:text('original_currency'),occurredOn:text('occurred_on').notNull(),orderId:text('order_id'),counterparty:text('counterparty'),note:text('note'),createdBy:text('created_by').notNull(),createdAt:integer('created_at').notNull(),voidedAt:integer('voided_at'),voidedBy:text('voided_by'),voidReason:text('void_reason'),
},table=>[index('idx_market_ledger_entries_occurred').on(table.occurredOn),index('idx_market_ledger_entries_order').on(table.orderId),index('idx_market_ledger_entries_kind').on(table.kind),index('idx_market_ledger_entries_kind_occurred').on(table.kind,table.occurredOn)]);

// Each order in the books, rebuilt from the account state with the rest of the operational projection.
export const orderFinance=sqliteTable('market_order_finance',{
 orderId:text('order_id').primaryKey(),customerId:text('customer_id').notNull(),status:text('status').notNull(),createdAt:integer('created_at').notNull(),paidAt:integer('paid_at'),month:text('month'),
 goods:integer('goods').notNull(),storeShipping:integer('store_shipping').notNull(),reserve:integer('reserve').notNull(),payable:integer('payable').notNull(),
 commission:integer('commission').notNull(),delivery:integer('delivery').notNull(),fxGain:integer('fx_gain').notNull(),services:integer('services').notNull(),revenue:integer('revenue').notNull(),updatedAt:integer('updated_at').notNull(),
 // Promo-code discount already taken off `commission` (migration 0017): shown in the books, never added back.
 promoDiscount:integer('promo_discount').notNull().default(0),
 checkoutSnapshot:text('checkout_snapshot'),
 // Prepaid duty and VAT, transit (migration 0028); NULL on rows written before it: read from the checkout snapshot.
 customsAdvance:integer('customs_advance'),vat:integer('vat'),
},table=>[index('idx_market_order_finance_month').on(table.month),index('idx_market_order_finance_customer').on(table.customerId),index('idx_market_order_finance_created').on(table.createdAt),index('idx_market_order_finance_status_created').on(table.status,table.createdAt)]);

// VAT scenarios are saved per accounting month, independently from ledger entries and customer charges.
export const vatScenarios=sqliteTable('market_vat_scenarios',{
 month:text('month').notNull(),revision:integer('revision').notNull(),createdAt:integer('created_at').notNull(),createdBy:text('created_by').notNull(),calculation:text('calculation').notNull(),
},table=>[
 primaryKey({columns:[table.month,table.revision]}),
 check('market_vat_scenarios_revision',sql`${table.revision} > 0`),
 check('market_vat_scenarios_calculation',sql`json_valid(${table.calculation})`),
]);

export const backupExports=sqliteTable('market_backup_exports',{
 id:text('id').primaryKey(),requestedBy:text('requested_by').notNull(),recordCount:integer('record_count').notNull(),checksum:text('checksum').notNull(),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_backup_exports_created').on(table.createdAt)]);

// Anonymous page-speed samples from visitors' browsers: route pattern and device class only
// (no account, IP or query string). Kept 30 days; the operator dashboard shows p75 per route.
export const webVitals=sqliteTable('market_web_vitals',{
 id:text('id').primaryKey(),route:text('route').notNull(),device:text('device').notNull(),ttfbMs:real('ttfb_ms'),fcpMs:real('fcp_ms'),lcpMs:real('lcp_ms'),inpMs:real('inp_ms'),cls:real('cls'),apiSlow:integer('api_slow'),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_web_vitals_created').on(table.createdAt),index('idx_market_web_vitals_route').on(table.route,table.createdAt)]);

// Operator notes about a customer (admin → Клиенты → карточка). Append-only; never passport or address data.
export const customerNotes=sqliteTable('market_customer_notes',{
 id:text('id').primaryKey(),customerId:text('customer_id').notNull(),authorId:text('author_id').notNull(),authorEmail:text('author_email').notNull(),text:text('text').notNull(),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_customer_notes_customer_created').on(table.customerId,table.createdAt)]);

// Paid data-collection jobs (lib/importer/brightdata.ts): one Bright Data snapshot per product link, its records (= credits)
// and the Tashkent day it finished. The books post the paid part per day (lib/market/provider-usage.ts). No customer data.
export const providerJobs=sqliteTable('market_provider_jobs',{
 snapshotId:text('snapshot_id').primaryKey(),provider:text('provider').notNull(),store:text('store').notNull(),dataset:text('dataset').notNull(),itemKey:text('item_key').notNull(),url:text('url').notNull(),purpose:text('purpose').notNull(),status:text('status').notNull(),records:integer('records').notNull().default(0),error:text('error'),month:text('month').notNull(),day:text('day'),createdAt:integer('created_at').notNull(),finishedAt:integer('finished_at'),
},table=>[index('idx_market_provider_jobs_item').on(table.itemKey,table.createdAt),index('idx_market_provider_jobs_month').on(table.provider,table.month),index('idx_market_provider_jobs_day').on(table.provider,table.day),index('idx_market_provider_jobs_status').on(table.provider,table.status,table.createdAt)]);

// Browser push subscriptions (Web Push, 27 October 2026): one row per browser that turned on Atlas notifications.
// The endpoint is the push service address of that browser; p256dh/auth are its public encryption keys, not secrets
// of the customer. Deleted with the account, when the browser drops it (404/410) or when the customer turns it off.
export const pushSubscriptions=sqliteTable('market_push_subscriptions',{
 endpoint:text('endpoint').primaryKey(),userId:text('user_id').notNull(),p256dh:text('p256dh').notNull(),auth:text('auth').notNull(),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_push_subscriptions_user').on(table.userId,table.createdAt)]);

// Import monitor (lib/market/import-monitor.ts): one row per live import attempt (ok / failed / link / unsupported),
// kept 30 days. The URL is the product link; the customer is only the account id (their contact goes to the owner's
// Telegram, never into this table).
export const importOutcomes=sqliteTable('market_import_outcomes',{
 id:text('id').primaryKey(),host:text('host').notNull(),kind:text('kind').notNull(),reason:text('reason'),detail:text('detail'),url:text('url').notNull(),userId:text('user_id'),createdAt:integer('created_at').notNull(),
},table=>[index('idx_market_import_outcomes_host').on(table.host,table.createdAt),index('idx_market_import_outcomes_created').on(table.createdAt)]);

// Promo codes (redesign stage 6, 1 November 2026; lib/market/promo.ts, lib/market/promo-store.ts). A code lowers only the
// Atlas service of a checkout. `uses` is counted by one conditional UPDATE when an order is placed, so the cap holds under
// concurrent checkouts; each checkout that used a code leaves one redemption row (unique by its checkout key).
// Migration 0018 (2 November 2026): `once_per_customer` per code, `returned_at` on a use given back after a cancel.
export const promoCodes=sqliteTable('market_promo_codes',{
 id:text('id').primaryKey(),code:text('code').notNull(),kind:text('kind').notNull(),value:real('value').notNull(),startsAt:integer('starts_at'),endsAt:integer('ends_at'),maxUses:integer('max_uses'),minOrder:integer('min_order'),active:integer('active').notNull().default(1),uses:integer('uses').notNull().default(0),oncePerCustomer:integer('once_per_customer').notNull().default(0),note:text('note'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),createdBy:text('created_by').notNull(),updatedBy:text('updated_by').notNull(),
},table=>[uniqueIndex('idx_market_promo_codes_code').on(table.code)]);
export const promoRedemptions=sqliteTable('market_promo_redemptions',{
 id:text('id').primaryKey(),codeId:text('code_id').notNull(),code:text('code').notNull(),userId:text('user_id').notNull(),batchId:text('batch_id').notNull(),orderIds:text('order_ids').notNull(),discount:integer('discount').notNull(),createdAt:integer('created_at').notNull(),returnedAt:integer('returned_at'),
},table=>[uniqueIndex('idx_market_promo_redemptions_batch').on(table.batchId),index('idx_market_promo_redemptions_code').on(table.codeId,table.createdAt),index('idx_market_promo_redemptions_user').on(table.codeId,table.userId)]);

// ---------- Tables of migrations 0021–0030 (brought into this file 8 December 2026) ----------
// Those migrations were written by hand (triggers, partial and descending indexes, CHECK and foreign keys); the
// definitions below describe the same tables so `npm run db:generate` diffs from the real schema (drizzle/meta,
// tests/drizzle-schema.test.mjs). Triggers live only in the SQL files. Two differences drizzle cannot express: a
// `TEXT PRIMARY KEY` written by hand allows NULL in SQLite while drizzle marks every key NOT NULL (the ids are never
// NULL), and the UNIQUE (account_id, batch_id) of market_order_requests is an inline constraint, not a named index.
// A schema change: edit this file, run `npm run db:generate -- --name=<name>`; when the change needs hand-written SQL
// (triggers, data moves), replace the generated SQL with it in the same file. Then `npm run db:generate` reports no changes.

// Telegram checkout (0021, 0022, 0024): one request per checkout batch; the triggers in 0021/0024 fill it and the outbox.
export const orderRequests=sqliteTable('market_order_requests',{
 id:text('id').primaryKey(),accountId:text('account_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),batchId:text('batch_id').notNull(),orderId:text('order_id').notNull(),createdAt:integer('created_at').notNull(),confirmedAt:integer('confirmed_at'),telegramSubject:text('telegram_subject'),
 contactProofAt:integer('contact_proof_at'),operatorConfirmedAt:integer('operator_confirmed_at'),
},table=>[unique('market_order_requests_account_batch').on(table.accountId,table.batchId),index('market_order_requests_telegram').on(table.telegramSubject,sql`created_at DESC`)]);
export const telegramInvites=sqliteTable('market_telegram_invites',{
 digest:text('digest').primaryKey(),requestId:text('request_id').notNull().references(()=>orderRequests.id,{onDelete:'cascade'}),expiresAt:integer('expires_at').notNull(),verifiedSubject:text('verified_subject'),verifiedContactAt:integer('verified_contact_at'),
},table=>[index('market_telegram_invites_request').on(table.requestId),index('market_telegram_invites_expiry').on(table.expiresAt)]);
export const telegramDialogs=sqliteTable('market_telegram_dialogs',{
 subject:text('subject').primaryKey(),name:text('name').notNull(),username:text('username').notNull(),locale:text('locale').notNull(),updatedAt:integer('updated_at').notNull(),pendingSince:integer('pending_since'),pendingInvite:text('pending_invite').references(()=>telegramInvites.digest,{onDelete:'set null'}),
},table=>[index('market_telegram_dialogs_recent').on(sql`updated_at DESC`),index('market_telegram_dialogs_waiting').on(table.pendingSince).where(sql`pending_since IS NOT NULL`)]);
export const telegramTickets=sqliteTable('market_telegram_tickets',{
 id:text('id').primaryKey(),subject:text('subject').notNull().references(()=>telegramDialogs.subject,{onDelete:'cascade'}),topic:text('topic').notNull(),orderId:text('order_id'),status:text('status').notNull(),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),waitingSince:integer('waiting_since'),
},table=>[
 index('market_telegram_tickets_customer').on(table.subject,sql`updated_at DESC`,sql`id DESC`),index('market_telegram_tickets_waiting').on(table.waitingSince).where(sql`status='open'`),index('market_telegram_tickets_order').on(table.subject,table.orderId),
 check('market_telegram_tickets_topic',sql`topic IN ('general', 'order', 'payment', 'delivery')`),check('market_telegram_tickets_status',sql`status IN ('draft', 'open', 'answered', 'closed')`),
]);
export const telegramMessages=sqliteTable('market_telegram_messages',{
 id:text('id').primaryKey(),subject:text('subject').notNull().references(()=>telegramDialogs.subject,{onDelete:'cascade'}),author:text('author').notNull(),text:text('text').notNull(),createdAt:integer('created_at').notNull(),
 ticketId:text('ticket_id').references(()=>telegramTickets.id,{onDelete:'cascade'}),attachmentMessageId:integer('attachment_message_id'),
},table=>[index('market_telegram_messages_thread').on(table.subject,sql`created_at DESC`,sql`id DESC`),index('market_telegram_messages_ticket').on(table.ticketId,sql`created_at DESC`,sql`id DESC`),check('market_telegram_messages_author',sql`author IN ('customer', 'bot', 'operator')`)]);
export const telegramOutbox=sqliteTable('market_telegram_outbox',{
 id:text('id').primaryKey(),kind:text('kind').notNull(),requestId:text('request_id').references(()=>orderRequests.id,{onDelete:'cascade'}),subject:text('subject').references(()=>telegramDialogs.subject,{onDelete:'cascade'}),messageId:text('message_id').references(()=>telegramMessages.id,{onDelete:'cascade'}),
 dueAt:integer('due_at').notNull(),queuedAt:integer('queued_at').notNull(),attempts:integer('attempts').notNull().default(0),lease:text('lease'),sentAt:integer('sent_at'),failedReason:text('failed_reason'),sentTo:text('sent_to'),telegramMessageId:integer('telegram_message_id'),
 ticketId:text('ticket_id').references(()=>telegramTickets.id,{onDelete:'cascade'}),
},table=>[index('market_telegram_outbox_due').on(table.dueAt).where(sql`sent_at IS NULL AND failed_reason IS NULL`),index('market_telegram_outbox_reply').on(table.sentTo,table.telegramMessageId),check('market_telegram_outbox_kind',sql`kind IN ('order', 'confirmed', 'support', 'overdue', 'reply')`)]);
export const customerActivity=sqliteTable('market_customer_activity',{
 id:text('id').primaryKey(),accountId:text('account_id').notNull(),kind:text('kind').notNull(),reference:text('reference'),createdAt:integer('created_at').notNull(),
},table=>[index('market_customer_activity_recent').on(table.accountId,sql`created_at DESC`,sql`id DESC`)]);
export const telegramPrompts=sqliteTable('market_telegram_prompts',{
 subject:text('subject').notNull(),promptId:integer('prompt_id').notNull(),ticketId:text('ticket_id').notNull().references(()=>telegramTickets.id,{onDelete:'cascade'}),role:text('role').notNull(),expiresAt:integer('expires_at').notNull(),
},table=>[primaryKey({columns:[table.subject,table.promptId]}),index('market_telegram_prompts_expiry').on(table.expiresAt),check('market_telegram_prompts_role',sql`role IN ('customer', 'operator')`)]);
// Telegram language choices (0023).
export const telegramPreferences=sqliteTable('market_telegram_preferences',{
 subject:text('subject').primaryKey(),language:text('language').notNull(),menuLanguage:text('menu_language'),menuVersion:integer('menu_version').notNull().default(0),revision:integer('revision').notNull().default(0),
},table=>[check('market_telegram_preferences_language',sql`language IN ('ru','uz','oz','en')`),check('market_telegram_preferences_menu_language',sql`menu_language IN ('ru','uz','oz','en')`)]);
// Shopping analytics per checkout batch (0025), pruned by the Telegram outbox job.
export const customerEngagement=sqliteTable('market_customer_engagement',{
 accountId:text('account_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),batchId:text('batch_id').notNull(),sessionId:text('session_id').notNull(),recordedAt:integer('recorded_at').notNull(),
 activeMs:integer('active_ms').notNull(),clicks:integer('clicks').notNull(),views:integer('views').notNull(),searches:text('searches').notNull(),products:text('products').notNull(),
},table=>[
 primaryKey({columns:[table.accountId,table.batchId]}),index('idx_customer_engagement_account_time').on(table.accountId,table.recordedAt),index('idx_customer_engagement_time').on(table.recordedAt),
 check('market_customer_engagement_active_ms',sql`active_ms BETWEEN 0 AND 60000`),check('market_customer_engagement_clicks',sql`clicks BETWEEN 0 AND 200`),check('market_customer_engagement_views',sql`views BETWEEN 0 AND 50`),
 check('market_customer_engagement_searches',sql`json_valid(searches) AND json_type(searches) = 'array'`),check('market_customer_engagement_products',sql`json_valid(products) AND json_type(products) = 'array'`),
]);
// Telegram contact names kept after a dialog goes (0026, filled by triggers).
export const telegramContacts=sqliteTable('market_telegram_contacts',{
 subject:text('subject').primaryKey(),name:text('name').notNull(),username:text('username'),updatedAt:integer('updated_at').notNull(),
});
// Order notices per account revision, sent in order (0027).
export const telegramOrderNoticeQueue=sqliteTable('market_telegram_order_notice_queue',{
 accountId:text('account_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),revision:integer('revision').notNull(),payload:text('payload').notNull(),queuedAt:integer('queued_at').notNull(),dueAt:integer('due_at').notNull(),
 messageIndex:integer('message_index').notNull().default(0),attempts:integer('attempts').notNull().default(0),lease:text('lease'),
},table=>[primaryKey({columns:[table.accountId,table.revision]}),index('market_telegram_order_notice_due').on(table.dueAt,table.queuedAt)]);

// Customer catalog signals (0029, lib/market/catalog-signals-server.ts): 30 days and at most 5000 rows each.
export const catalogCustomerLinks=sqliteTable('market_catalog_customer_links',{
 id:text('id').primaryKey(),sourceUrl:text('source_url').notNull(),draft:text('draft').notNull(),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),
},table=>[uniqueIndex('idx_market_catalog_customer_links_url').on(table.sourceUrl),index('idx_market_catalog_customer_links_updated').on(table.updatedAt)]);
export const catalogAvailabilityReports=sqliteTable('market_catalog_availability_reports',{
 id:text('id').primaryKey(),productId:text('product_id').notNull(),sourceUrl:text('source_url').notNull(),answer:text('answer').notNull(),variant:text('variant'),reporterId:text('reporter_id').notNull(),createdAt:integer('created_at').notNull(),resolvedAt:integer('resolved_at'),
},table=>[index('idx_market_catalog_availability_reports_product').on(table.productId,table.reporterId),index('idx_market_catalog_availability_reports_created').on(table.createdAt)]);
// Store check records of catalog cards (0030, lib/market/catalog-checks.ts).
export const catalogChecks=sqliteTable('market_catalog_checks',{
 entryId:text('entry_id').primaryKey(),state:text('state').notNull(),checkedAt:integer('checked_at').notNull(),
});
