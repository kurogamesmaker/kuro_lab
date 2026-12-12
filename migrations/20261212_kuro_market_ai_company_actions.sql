CREATE TABLE IF NOT EXISTS market_ai_company_actions (
 id TEXT PRIMARY KEY,
 symbol TEXT NOT NULL,
 action_type TEXT NOT NULL CHECK (action_type IN ('company_update','share_issue')),
 details_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_ai_company_actions_created ON market_ai_company_actions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_market_ai_company_actions_symbol_created ON market_ai_company_actions(symbol,created_at DESC);
