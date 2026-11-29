-- Internal VAT scenarios, with the assumptions, result and original quote totals at save time.
CREATE TABLE `market_vat_scenarios` (
  `month` TEXT NOT NULL,
  `revision` INTEGER NOT NULL CHECK (`revision` > 0),
  `created_at` INTEGER NOT NULL,
  `created_by` TEXT NOT NULL,
  `calculation` TEXT NOT NULL CHECK (json_valid(`calculation`)),
  PRIMARY KEY (`month`, `revision`)
);
