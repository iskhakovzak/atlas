CREATE TABLE market_order_requests (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES market_accounts(user_id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  telegram_subject TEXT,
  UNIQUE (account_id, batch_id)
);
CREATE INDEX market_order_requests_telegram ON market_order_requests (telegram_subject, created_at DESC);

CREATE TABLE market_telegram_invites (
  digest TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES market_order_requests(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  verified_subject TEXT,
  verified_contact_at INTEGER
);
CREATE INDEX market_telegram_invites_request ON market_telegram_invites (request_id);
CREATE INDEX market_telegram_invites_expiry ON market_telegram_invites (expires_at);

CREATE TABLE market_telegram_dialogs (
  subject TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL,
  locale TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  pending_since INTEGER,
  pending_invite TEXT REFERENCES market_telegram_invites(digest) ON DELETE SET NULL
);
CREATE INDEX market_telegram_dialogs_recent ON market_telegram_dialogs (updated_at DESC);
CREATE INDEX market_telegram_dialogs_waiting ON market_telegram_dialogs (pending_since) WHERE pending_since IS NOT NULL;

CREATE TABLE market_telegram_messages (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES market_telegram_dialogs(subject) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('customer', 'bot', 'operator')),
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX market_telegram_messages_thread ON market_telegram_messages (subject, created_at DESC, id DESC);

CREATE TABLE market_telegram_outbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('order', 'confirmed', 'support', 'overdue', 'reply')),
  request_id TEXT REFERENCES market_order_requests(id) ON DELETE CASCADE,
  subject TEXT REFERENCES market_telegram_dialogs(subject) ON DELETE CASCADE,
  message_id TEXT REFERENCES market_telegram_messages(id) ON DELETE CASCADE,
  due_at INTEGER NOT NULL,
  queued_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  sent_at INTEGER,
  failed_reason TEXT,
  sent_to TEXT,
  telegram_message_id INTEGER
);
CREATE INDEX market_telegram_outbox_due ON market_telegram_outbox (due_at) WHERE sent_at IS NULL AND failed_reason IS NULL;
CREATE INDEX market_telegram_outbox_reply ON market_telegram_outbox (sent_to, telegram_message_id);

CREATE TABLE market_customer_activity (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reference TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX market_customer_activity_recent ON market_customer_activity (account_id, created_at DESC, id DESC);

-- Checkout and its alert are committed together with the account CAS, including promo checkouts.
-- There is always at least one new order, and checkoutCart prepends those orders to the document.
CREATE TRIGGER market_capture_manual_checkout AFTER UPDATE OF state ON market_accounts
WHEN json_extract(NEW.state, '$.orders[0].manualCheckout') = 1
  AND json_extract(NEW.state, '$.orders[0].batchId') IS NOT NULL
  AND json_extract(NEW.state, '$.orders[0].id') IS NOT json_extract(OLD.state, '$.orders[0].id')
BEGIN
  INSERT OR IGNORE INTO market_order_requests (id, account_id, batch_id, order_id, created_at)
  VALUES (lower(hex(randomblob(16))), NEW.user_id, json_extract(NEW.state, '$.orders[0].batchId'),
    json_extract(NEW.state, '$.orders[0].id'), json_extract(NEW.state, '$.orders[0].createdAt'));
END;

CREATE TRIGGER market_enqueue_manual_checkout AFTER INSERT ON market_order_requests
BEGIN
  INSERT INTO market_telegram_outbox (id, kind, request_id, due_at, queued_at)
  VALUES ('order:' || NEW.id, 'order', NEW.id, NEW.created_at, NEW.created_at);
  INSERT INTO market_customer_activity (id, account_id, kind, reference, created_at)
  VALUES ('checkout:' || NEW.id, NEW.account_id, 'checkout', NEW.order_id, NEW.created_at);
END;

CREATE TRIGGER market_enqueue_confirmed_checkout AFTER UPDATE OF confirmed_at ON market_order_requests
WHEN OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL
BEGIN
  INSERT INTO market_telegram_outbox (id, kind, request_id, subject, due_at, queued_at)
  VALUES ('confirmed:' || NEW.id, 'confirmed', NEW.id, NEW.telegram_subject, NEW.confirmed_at, NEW.confirmed_at);
  INSERT INTO market_customer_activity (id, account_id, kind, reference, created_at)
  VALUES ('telegram:' || NEW.id, NEW.account_id, 'telegram-confirmed', NEW.order_id, NEW.confirmed_at);
END;
