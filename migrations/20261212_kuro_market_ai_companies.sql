-- AI-managed listed companies. These ledgers are separate from user balances and BOT accounts.
CREATE TABLE IF NOT EXISTS market_ai_company_settings (
 id INTEGER PRIMARY KEY CHECK (id=1),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
 interval_minutes INTEGER NOT NULL DEFAULT 360 CHECK (interval_minutes IN (360,720,1440)),
 max_runs_per_tick INTEGER NOT NULL DEFAULT 1 CHECK (max_runs_per_tick BETWEEN 1 AND 2),
 updated_at TEXT NOT NULL,
 updated_by TEXT
);
INSERT OR IGNORE INTO market_ai_company_settings(id,enabled,interval_minutes,max_runs_per_tick,updated_at,updated_by)
VALUES(1,0,360,1,CURRENT_TIMESTAMP,NULL);

CREATE TABLE IF NOT EXISTS market_ai_companies (
 symbol TEXT PRIMARY KEY,
 company_name TEXT NOT NULL,
 persona TEXT NOT NULL CHECK (persona IN ('growth','stability','efficiency','innovation','value')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
 cash REAL NOT NULL DEFAULT 100000,
 revenue REAL NOT NULL DEFAULT 24000,
 expenses REAL NOT NULL DEFAULT 18000,
 net_profit REAL NOT NULL DEFAULT 6000,
 cumulative_revenue REAL NOT NULL DEFAULT 0,
 cumulative_expenses REAL NOT NULL DEFAULT 0,
 reputation REAL NOT NULL DEFAULT 50,
 research_points REAL NOT NULL DEFAULT 0,
 decision_count INTEGER NOT NULL DEFAULT 0,
 last_action TEXT NOT NULL DEFAULT '',
 last_summary TEXT NOT NULL DEFAULT '',
 last_decision_at TEXT,
 next_run_at TEXT,
 last_error TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_ai_companies_schedule
 ON market_ai_companies(enabled,next_run_at,symbol);

CREATE TABLE IF NOT EXISTS market_ai_company_decisions (
 id TEXT PRIMARY KEY,
 symbol TEXT NOT NULL,
 action TEXT NOT NULL CHECK (action IN ('marketing','research','expansion','efficiency','hold')),
 budget_kco REAL NOT NULL DEFAULT 0,
 revenue REAL NOT NULL DEFAULT 0,
 expenses REAL NOT NULL DEFAULT 0,
 net_profit REAL NOT NULL DEFAULT 0,
 headline TEXT NOT NULL,
 summary TEXT NOT NULL,
 rationale TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_ai_company_decisions_created
 ON market_ai_company_decisions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_market_ai_company_decisions_symbol_created
 ON market_ai_company_decisions(symbol,created_at DESC);
