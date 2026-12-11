-- KURO MARKET shared economy schema.
-- Applied to the production KURO_BACKEND_DB (kuro-backend-data).
CREATE TABLE IF NOT EXISTS market_shared_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  config_version INTEGER NOT NULL DEFAULT 1,
  last_tick_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE TABLE IF NOT EXISTS market_user_accounts (
  user_id TEXT PRIMARY KEY,
  cash REAL NOT NULL DEFAULT 10000,
  holdings_json TEXT NOT NULL DEFAULT '{}',
  wallets_json TEXT NOT NULL DEFAULT '{}',
  orders_json TEXT NOT NULL DEFAULT '[]',
  history_json TEXT NOT NULL DEFAULT '[]',
  fx_history_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_admin_audit (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_user_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_accounts_updated ON market_user_accounts(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_market_audit_created ON market_admin_audit(created_at DESC);
CREATE TABLE IF NOT EXISTS market_tx_guard (
  ok INTEGER NOT NULL CHECK (ok = 1)
);
