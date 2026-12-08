-- Catalog check state outside the catalog document (8 December 2026): lib/market/catalog-checks.ts.
-- A scheduled stock check that finds the card unchanged records its result here instead of rewriting the whole
-- catalog. One row per catalog card; rows of removed cards are pruned by the scheduled run. New table only.
CREATE TABLE IF NOT EXISTS `market_catalog_checks` (
	`entry_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`checked_at` integer NOT NULL
);
