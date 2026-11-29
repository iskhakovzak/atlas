ALTER TABLE market_order_requests ADD COLUMN contact_proof_at INTEGER;

CREATE TABLE market_telegram_tickets (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES market_telegram_dialogs(subject) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK (topic IN ('general', 'order', 'payment', 'delivery')),
  order_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'open', 'answered', 'closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  waiting_since INTEGER
);
CREATE INDEX market_telegram_tickets_customer ON market_telegram_tickets (subject, updated_at DESC, id DESC);
CREATE INDEX market_telegram_tickets_waiting ON market_telegram_tickets (waiting_since) WHERE status='open';
CREATE INDEX market_telegram_tickets_order ON market_telegram_tickets (subject, order_id);

ALTER TABLE market_telegram_messages ADD COLUMN ticket_id TEXT REFERENCES market_telegram_tickets(id) ON DELETE CASCADE;
ALTER TABLE market_telegram_messages ADD COLUMN attachment_message_id INTEGER;
CREATE INDEX market_telegram_messages_ticket ON market_telegram_messages (ticket_id, created_at DESC, id DESC);

ALTER TABLE market_telegram_outbox ADD COLUMN ticket_id TEXT REFERENCES market_telegram_tickets(id) ON DELETE CASCADE;

CREATE TABLE market_telegram_prompts (
  subject TEXT NOT NULL,
  prompt_id INTEGER NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES market_telegram_tickets(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('customer', 'operator')),
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (subject, prompt_id)
);
CREATE INDEX market_telegram_prompts_expiry ON market_telegram_prompts (expires_at);

-- Keep existing conversations and pending replies under one ticket per chat.
INSERT INTO market_telegram_tickets (id, subject, topic, status, created_at, updated_at, waiting_since)
SELECT lower(hex(randomblob(16))), d.subject, 'general',
  CASE WHEN d.pending_since IS NOT NULL AND EXISTS (
    SELECT 1 FROM market_telegram_messages
    WHERE subject=d.subject AND author='customer' AND created_at=d.pending_since
  ) THEN 'open' ELSE 'answered' END,
  (SELECT MIN(created_at) FROM market_telegram_messages WHERE subject=d.subject), d.updated_at, NULL
FROM market_telegram_dialogs d
WHERE EXISTS (SELECT 1 FROM market_telegram_messages WHERE subject=d.subject AND author IN ('customer','operator'));

UPDATE market_telegram_tickets SET waiting_since=(
  SELECT pending_since FROM market_telegram_dialogs WHERE subject=market_telegram_tickets.subject
) WHERE status='open';

UPDATE market_telegram_messages
SET ticket_id=(SELECT id FROM market_telegram_tickets WHERE subject=market_telegram_messages.subject);

UPDATE market_telegram_outbox
SET ticket_id=(SELECT id FROM market_telegram_tickets WHERE subject=market_telegram_outbox.subject)
WHERE kind IN ('support','overdue','reply');

-- Each confirmed checkout gets an independent conversation for follow-up.
INSERT INTO market_telegram_tickets (id, subject, topic, order_id, status, created_at, updated_at, waiting_since)
SELECT r.id, r.telegram_subject, 'order', r.order_id,
  'answered', r.confirmed_at, r.confirmed_at, NULL
FROM market_order_requests r JOIN market_telegram_dialogs d ON d.subject=r.telegram_subject
WHERE r.confirmed_at IS NOT NULL;

UPDATE market_telegram_tickets SET status='open',waiting_since=(
  SELECT pending_since FROM market_telegram_dialogs WHERE subject=market_telegram_tickets.subject
)
WHERE id IN (
  SELECT (SELECT t.id FROM market_telegram_tickets t WHERE t.subject=d.subject AND t.topic='order'
    AND t.created_at<=d.pending_since ORDER BY t.created_at DESC,t.id DESC LIMIT 1)
  FROM market_telegram_dialogs d WHERE d.pending_since IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM market_telegram_tickets t WHERE t.subject=d.subject AND t.status='open'
  )
);

UPDATE market_telegram_dialogs SET pending_since=(
  SELECT MIN(waiting_since) FROM market_telegram_tickets WHERE subject=market_telegram_dialogs.subject
) WHERE pending_since IS NOT NULL;

CREATE TRIGGER market_open_telegram_order_ticket AFTER UPDATE OF confirmed_at ON market_order_requests
WHEN OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL
BEGIN
  INSERT INTO market_telegram_tickets (id, subject, topic, order_id, status, created_at, updated_at, waiting_since)
  VALUES (NEW.id, NEW.telegram_subject, 'order', NEW.order_id, 'open', NEW.confirmed_at, NEW.confirmed_at, NEW.confirmed_at);
END;

CREATE TRIGGER market_sync_telegram_waiting_after_insert AFTER INSERT ON market_telegram_tickets
WHEN NEW.waiting_since IS NOT NULL
BEGIN
  UPDATE market_telegram_dialogs
  SET pending_since=(SELECT MIN(waiting_since) FROM market_telegram_tickets WHERE subject=NEW.subject),
      updated_at=MAX(updated_at,NEW.updated_at)
  WHERE subject=NEW.subject;
END;

CREATE TRIGGER market_sync_telegram_waiting_after_update AFTER UPDATE OF waiting_since, updated_at ON market_telegram_tickets
WHEN NEW.status <> 'draft'
BEGIN
  UPDATE market_telegram_dialogs
  SET pending_since=(SELECT MIN(waiting_since) FROM market_telegram_tickets WHERE subject=NEW.subject),
      updated_at=MAX(updated_at,NEW.updated_at)
  WHERE subject=NEW.subject;
END;
