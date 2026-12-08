-- Customer catalog signals outside the shared catalog document (8 December 2026): lib/market/catalog-signals-server.ts.
-- Link drafts from customer carts and stock answers from customers no longer rewrite the catalog and no longer count
-- towards its 2000 entries. Each table keeps 30 days and at most 5000 rows. New tables only; existing drafts and
-- reports move here from the catalog document once, at runtime (moveCustomerSignalsOutOfCatalog).
CREATE TABLE IF NOT EXISTS `market_catalog_customer_links` (
	`id` text PRIMARY KEY NOT NULL,
	`source_url` text NOT NULL,
	`draft` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `idx_market_catalog_customer_links_url` ON `market_catalog_customer_links` (`source_url`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_market_catalog_customer_links_updated` ON `market_catalog_customer_links` (`updated_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `market_catalog_availability_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`source_url` text NOT NULL,
	`answer` text NOT NULL,
	`variant` text,
	`reporter_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_market_catalog_availability_reports_product` ON `market_catalog_availability_reports` (`product_id`,`reporter_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_market_catalog_availability_reports_created` ON `market_catalog_availability_reports` (`created_at`);
