-- Original server-side checkout figures, before settlement. Orders created earlier keep NULL.
ALTER TABLE `market_order_finance` ADD `checkout_snapshot` text;
