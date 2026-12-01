CREATE TABLE market_telegram_order_notice_queue (
  account_id TEXT NOT NULL REFERENCES market_accounts(user_id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL,
  queued_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  message_index INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  PRIMARY KEY (account_id, revision)
);
CREATE INDEX market_telegram_order_notice_due ON market_telegram_order_notice_queue (due_at, queued_at);
