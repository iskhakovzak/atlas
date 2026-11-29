CREATE TABLE market_telegram_preferences (
  subject TEXT PRIMARY KEY,
  language TEXT NOT NULL CHECK (language IN ('ru','uz','oz','en')),
  menu_language TEXT CHECK (menu_language IN ('ru','uz','oz','en')),
  menu_version INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0
);
