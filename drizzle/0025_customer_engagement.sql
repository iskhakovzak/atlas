CREATE TABLE market_customer_engagement (
  account_id TEXT NOT NULL REFERENCES market_accounts(user_id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  active_ms INTEGER NOT NULL CHECK (active_ms BETWEEN 0 AND 60000),
  clicks INTEGER NOT NULL CHECK (clicks BETWEEN 0 AND 200),
  views INTEGER NOT NULL CHECK (views BETWEEN 0 AND 50),
  searches TEXT NOT NULL CHECK (json_valid(searches) AND json_type(searches) = 'array'),
  products TEXT NOT NULL CHECK (json_valid(products) AND json_type(products) = 'array'),
  PRIMARY KEY (account_id, batch_id)
);
--> statement-breakpoint
CREATE INDEX idx_customer_engagement_account_time ON market_customer_engagement (account_id, recorded_at);
--> statement-breakpoint
CREATE INDEX idx_customer_engagement_time ON market_customer_engagement (recorded_at);
