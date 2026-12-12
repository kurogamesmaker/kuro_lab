-- Dedicated KURO MARKET BOT investor pool and batched runtime.
-- This file is intentionally idempotent because the deploy workflow reapplies it.

CREATE TABLE IF NOT EXISTS market_bot_settings (
 id INTEGER PRIMARY KEY CHECK (id=1),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
 max_trades_per_tick INTEGER NOT NULL DEFAULT 3 CHECK (max_trades_per_tick BETWEEN 1 AND 6),
 cooldown_seconds INTEGER NOT NULL DEFAULT 180 CHECK (cooldown_seconds BETWEEN 120 AND 3600),
 updated_at TEXT NOT NULL,
 updated_by TEXT
);
INSERT OR IGNORE INTO market_bot_settings(id,enabled,max_trades_per_tick,cooldown_seconds,updated_at,updated_by)
VALUES(1,1,3,180,CURRENT_TIMESTAMP,NULL);

CREATE TABLE IF NOT EXISTS market_bot_accounts (
 bot_id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 strategy TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
 cash REAL NOT NULL DEFAULT 10000,
 holdings_json TEXT NOT NULL DEFAULT '{}',
 history_json TEXT NOT NULL DEFAULT '[]',
 trade_count INTEGER NOT NULL DEFAULT 0,
 last_trade_at TEXT,
 last_error TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_bot_trades (
 id TEXT PRIMARY KEY,
 bot_id TEXT NOT NULL,
 symbol TEXT NOT NULL,
 side TEXT NOT NULL CHECK (side IN ('buy','sell')),
 quantity INTEGER NOT NULL,
 price REAL NOT NULL,
 notional REAL NOT NULL,
 fee REAL NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_bots_schedule
 ON market_bot_accounts(enabled,last_trade_at,bot_id);
CREATE INDEX IF NOT EXISTS idx_market_bots_cursor
 ON market_bot_accounts(enabled,bot_id,last_trade_at);
CREATE INDEX IF NOT EXISTS idx_market_bot_trades_created
 ON market_bot_trades(created_at DESC);

CREATE TABLE IF NOT EXISTS market_bot_runtime (
 id INTEGER PRIMARY KEY CHECK (id=1),
 cursor_bot_id TEXT NOT NULL DEFAULT '',
 last_run_at TEXT,
 last_batch_id TEXT,
 version INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO market_bot_runtime(id,cursor_bot_id,last_run_at,last_batch_id,version,updated_at)
VALUES(1,'',NULL,NULL,1,CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS market_bot_batches (
 batch_id TEXT PRIMARY KEY,
 scheduled_at_ms INTEGER NOT NULL,
 evaluated_count INTEGER NOT NULL DEFAULT 0,
 trade_count INTEGER NOT NULL DEFAULT 0,
 volume INTEGER NOT NULL DEFAULT 0,
 notional REAL NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_bot_batches_created
 ON market_bot_batches(scheduled_at_ms DESC);

-- Keep the original 15 named accounts for compatibility and add enough virtual
-- investor profiles to make the total population exactly 10,000.
INSERT OR IGNORE INTO market_bot_accounts(bot_id,name,strategy,enabled,cash,created_at,updated_at) VALUES
('kuro-bot-momentum-01','トレンド観測01','momentum',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-momentum-02','トレンド観測02','momentum',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-momentum-03','トレンド観測03','momentum',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-value-01','バリュー調査01','value',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-value-02','バリュー調査02','value',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-value-03','バリュー調査03','value',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-contrarian-01','逆張り分析01','contrarian',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-contrarian-02','逆張り分析02','contrarian',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-contrarian-03','逆張り分析03','contrarian',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-news-01','ニュース読解01','news',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-news-02','ニュース読解02','news',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-news-03','ニュース読解03','news',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-balanced-01','市場バランス01','balanced',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-balanced-02','市場バランス02','balanced',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('kuro-bot-balanced-03','市場バランス03','balanced',1,10000,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

WITH digits(d) AS (
 VALUES(0),(1),(2),(3),(4),(5),(6),(7),(8),(9)
),
generated AS (
 SELECT a.d*1000+b.d*100+c.d*10+d.d+1 AS seq
 FROM digits a CROSS JOIN digits b CROSS JOIN digits c CROSS JOIN digits d
)
INSERT OR IGNORE INTO market_bot_accounts(
 bot_id,name,strategy,enabled,cash,holdings_json,history_json,trade_count,
 last_trade_at,last_error,version,created_at,updated_at
)
SELECT
 'kuro-bot-' ||
 CASE ((seq-16)%5)
  WHEN 0 THEN 'momentum'
  WHEN 1 THEN 'value'
  WHEN 2 THEN 'contrarian'
  WHEN 3 THEN 'news'
  ELSE 'balanced'
 END || '-' || printf('%05d',seq),
 '投資家 ' || printf('%05d',seq),
 CASE ((seq-16)%5)
  WHEN 0 THEN 'momentum'
  WHEN 1 THEN 'value'
  WHEN 2 THEN 'contrarian'
  WHEN 3 THEN 'news'
  ELSE 'balanced'
 END,
 1,
 5000 + ((seq*7919)%15001),
 '{}','[]',0,NULL,'',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
FROM generated
WHERE seq BETWEEN 16 AND 10000;
