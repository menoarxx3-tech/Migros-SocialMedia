'use strict';
// is_demo = 1 marks generated sample rows. Analytics never mix them with real rows (see services/storage/settings: dataMode).
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, role TEXT NOT NULL,
  password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, lang TEXT, theme TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), last_login TEXT);
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));

CREATE TABLE IF NOT EXISTS brands (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT, tone TEXT, color TEXT, is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(name, is_demo));
CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT, address TEXT, phone TEXT, hours TEXT, is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(name, is_demo));
CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, sku TEXT NOT NULL, name TEXT NOT NULL, brand TEXT, category TEXT, price REAL, cost REAL, description TEXT, image TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(sku, is_demo));
CREATE TABLE IF NOT EXISTS sales (id INTEGER PRIMARY KEY, date TEXT NOT NULL, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL, quantity REAL NOT NULL, revenue REAL NOT NULL, doc_no TEXT, row_hash TEXT NOT NULL UNIQUE, import_id INTEGER, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_sales_date ON sales(is_demo, date);
CREATE INDEX IF NOT EXISTS ix_sales_product ON sales(product_id, date);
CREATE TABLE IF NOT EXISTS inventory (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE,
  quantity REAL NOT NULL, min_stock REAL, lead_time_days INTEGER, expiry_date TEXT, updated_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS ux_inventory ON inventory(product_id, IFNULL(branch_id,0), IFNULL(expiry_date,''));

CREATE TABLE IF NOT EXISTS campaigns (id INTEGER PRIMARY KEY, name TEXT NOT NULL, brand TEXT, product TEXT, objective TEXT, audience TEXT, start_date TEXT, end_date TEXT, budget REAL,
  platforms TEXT, creatives TEXT, message TEXT, expected_kpis TEXT, status TEXT NOT NULL DEFAULT 'planned', strategy TEXT, is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS campaign_results (id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, date TEXT NOT NULL, variant TEXT NOT NULL DEFAULT '', channel TEXT,
  impressions REAL, clicks REAL, engagements REAL, conversions REAL, cost REAL, revenue REAL, row_hash TEXT NOT NULL UNIQUE, import_id INTEGER, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_cr ON campaign_results(is_demo, date);
CREATE TABLE IF NOT EXISTS marketing_spend (id INTEGER PRIMARY KEY, date TEXT NOT NULL, channel TEXT NOT NULL, description TEXT, amount REAL NOT NULL, row_hash TEXT NOT NULL UNIQUE, import_id INTEGER, is_demo INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS social_accounts (id INTEGER PRIMARY KEY, platform TEXT NOT NULL, name TEXT NOT NULL, external_id TEXT, status TEXT NOT NULL DEFAULT 'manual', followers INTEGER, last_sync TEXT, last_error TEXT,
  expires_at TEXT, is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(platform, name, is_demo));
CREATE TABLE IF NOT EXISTS social_posts (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES social_accounts(id) ON DELETE CASCADE, platform TEXT NOT NULL, external_id TEXT NOT NULL, published_at TEXT NOT NULL, type TEXT,
  content TEXT, hashtags TEXT, url TEXT, reach REAL, impressions REAL, views REAL, likes REAL, comments REAL, shares REAL, clicks REAL, is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(platform, external_id, is_demo));
CREATE INDEX IF NOT EXISTS ix_posts ON social_posts(is_demo, published_at);
CREATE TABLE IF NOT EXISTS social_followers (account_id INTEGER NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE, date TEXT NOT NULL, followers INTEGER NOT NULL, PRIMARY KEY(account_id, date));
CREATE TABLE IF NOT EXISTS social_interactions (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES social_accounts(id) ON DELETE CASCADE, platform TEXT NOT NULL, post_id INTEGER REFERENCES social_posts(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL, kind TEXT NOT NULL, author TEXT, text TEXT, sentiment TEXT, handled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(platform, external_id, is_demo));

CREATE TABLE IF NOT EXISTS contents (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT, body TEXT NOT NULL, brand TEXT, product TEXT, language TEXT, platform TEXT, params TEXT, source TEXT NOT NULL, model TEXT,
  user_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS media_assets (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, file TEXT, mime TEXT, prompt TEXT, source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ready', job TEXT, error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS calendar_items (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT, platform TEXT, category TEXT, status TEXT NOT NULL DEFAULT 'draft', scheduled_at TEXT NOT NULL,
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL, account_id INTEGER REFERENCES social_accounts(id) ON DELETE SET NULL, asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
  external_id TEXT, error TEXT, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_cal ON calendar_items(scheduled_at);

CREATE TABLE IF NOT EXISTS kb_documents (id INTEGER PRIMARY KEY, name TEXT NOT NULL, file TEXT, type TEXT NOT NULL, size INTEGER, approved INTEGER NOT NULL DEFAULT 0, chunks INTEGER NOT NULL DEFAULT 0, embedded TEXT, error TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS kb_chunks (id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE, idx INTEGER NOT NULL, text TEXT NOT NULL, embedding BLOB);
CREATE INDEX IF NOT EXISTS ix_chunks ON kb_chunks(document_id);
CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(text, content='kb_chunks', content_rowid='id', tokenize="unicode61 remove_diacritics 2");
CREATE TRIGGER IF NOT EXISTS kb_ai AFTER INSERT ON kb_chunks BEGIN INSERT INTO kb_fts(rowid, text) VALUES (new.id, new.text); END;
CREATE TRIGGER IF NOT EXISTS kb_ad AFTER DELETE ON kb_chunks BEGIN INSERT INTO kb_fts(kb_fts, rowid, text) VALUES ('delete', old.id, old.text); END;
CREATE TABLE IF NOT EXISTS conversations (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, external_id TEXT, customer TEXT, category TEXT NOT NULL DEFAULT 'general', status TEXT NOT NULL DEFAULT 'open', assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS conversation_messages (id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, role TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'sent',
  sources TEXT, engine TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS ix_cm ON conversation_messages(conversation_id);

CREATE TABLE IF NOT EXISTS chat_threads (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'general', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE, role TEXT NOT NULL, body TEXT NOT NULL, engine TEXT, tools TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));

CREATE TABLE IF NOT EXISTS competitors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, website TEXT, segment TEXT, strengths TEXT, weaknesses TEXT, notes TEXT, is_demo INTEGER NOT NULL DEFAULT 0, UNIQUE(name, is_demo));
CREATE TABLE IF NOT EXISTS competitor_prices (id INTEGER PRIMARY KEY, competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, product_name TEXT NOT NULL, price REAL NOT NULL,
  promo INTEGER NOT NULL DEFAULT 0, date TEXT NOT NULL, source TEXT NOT NULL, row_hash TEXT NOT NULL UNIQUE, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS competitor_activity (id INTEGER PRIMARY KEY, competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT, url TEXT, date TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS competitor_watch (id INTEGER PRIMARY KEY, competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, label TEXT NOT NULL, url TEXT NOT NULL, last_price REAL, last_checked TEXT, last_error TEXT);

CREATE TABLE IF NOT EXISTS imports (id INTEGER PRIMARY KEY, type TEXT NOT NULL, filename TEXT NOT NULL, total INTEGER, inserted INTEGER, duplicates INTEGER, errors INTEGER, error_rows TEXT, user_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS workflows (id INTEGER PRIMARY KEY, name TEXT NOT NULL, task TEXT NOT NULL, cron TEXT NOT NULL, params TEXT, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS workflow_runs (id INTEGER PRIMARY KEY, workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, trigger TEXT NOT NULL, status TEXT NOT NULL, message TEXT, output TEXT, started_at TEXT NOT NULL, finished_at TEXT);
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, date_from TEXT, date_to TEXT, format TEXT NOT NULL, file TEXT NOT NULL, data_mode TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'manual', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, level TEXT NOT NULL DEFAULT 'info', title TEXT NOT NULL, body TEXT, link TEXT, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, action TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS ai_usage (id INTEGER PRIMARY KEY, provider TEXT NOT NULL, model TEXT, task TEXT, tokens_in INTEGER, tokens_out INTEGER, cost REAL, ok INTEGER NOT NULL, error TEXT, ms INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
`;

// Append SQL strings here to evolve existing databases; each runs once (PRAGMA user_version).
const MIGRATIONS = [];

module.exports = { SCHEMA, MIGRATIONS };
