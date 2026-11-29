CREATE TABLE market_telegram_contacts (
  subject TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT,
  updated_at INTEGER NOT NULL
);

INSERT INTO market_telegram_contacts (subject,name,username,updated_at)
SELECT subject,name,NULLIF(username,''),updated_at FROM market_telegram_dialogs;

CREATE TRIGGER market_capture_telegram_contact_after_insert AFTER INSERT ON market_telegram_dialogs
BEGIN
  INSERT INTO market_telegram_contacts (subject,name,username,updated_at)
  VALUES (NEW.subject,NEW.name,NULLIF(NEW.username,''),NEW.updated_at)
  ON CONFLICT(subject) DO UPDATE SET name=excluded.name,username=excluded.username,updated_at=excluded.updated_at
  WHERE excluded.updated_at>=market_telegram_contacts.updated_at;
END;

CREATE TRIGGER market_capture_telegram_contact_after_profile_update AFTER UPDATE OF name,username ON market_telegram_dialogs
BEGIN
  INSERT INTO market_telegram_contacts (subject,name,username,updated_at)
  VALUES (NEW.subject,NEW.name,NULLIF(NEW.username,''),NEW.updated_at)
  ON CONFLICT(subject) DO UPDATE SET name=excluded.name,username=excluded.username,updated_at=excluded.updated_at
  WHERE excluded.updated_at>=market_telegram_contacts.updated_at;
END;
