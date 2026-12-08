-- The prepaid duty and the VAT of each order in the books (8.12.2026): transit for customs and the state, never Atlas income.
-- NULL on rows written before this migration: the books then read the order's checkout snapshot.
ALTER TABLE `market_order_finance` ADD `customs_advance` integer;--> statement-breakpoint
ALTER TABLE `market_order_finance` ADD `vat` integer;
