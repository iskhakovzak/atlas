ALTER TABLE market_order_requests ADD COLUMN operator_confirmed_at INTEGER;

CREATE TRIGGER market_log_operator_order_confirmation AFTER UPDATE OF operator_confirmed_at ON market_order_requests
WHEN OLD.operator_confirmed_at IS NULL AND NEW.operator_confirmed_at IS NOT NULL
BEGIN
  INSERT INTO market_customer_activity (id, account_id, kind, reference, created_at)
  VALUES ('operator-confirmed:' || NEW.id, NEW.account_id, 'operator-confirmed', NEW.order_id, NEW.operator_confirmed_at);
END;

-- Either person may confirm first. Send the acceptance only after the buyer's chat is verified.
CREATE TRIGGER market_notify_operator_order_confirmation AFTER UPDATE OF operator_confirmed_at, confirmed_at ON market_order_requests
WHEN NEW.operator_confirmed_at IS NOT NULL AND NEW.confirmed_at IS NOT NULL AND NEW.telegram_subject IS NOT NULL
  AND (OLD.operator_confirmed_at IS NULL OR OLD.confirmed_at IS NULL)
BEGIN
  INSERT OR IGNORE INTO market_telegram_outbox (id, kind, request_id, subject, due_at, queued_at)
  VALUES ('approved:' || NEW.id, 'reply', NEW.id, NEW.telegram_subject,
    MAX(NEW.operator_confirmed_at, NEW.confirmed_at), MAX(NEW.operator_confirmed_at, NEW.confirmed_at));
END;
