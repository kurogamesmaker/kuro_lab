-- Dedicated KURO MARKET BOT accounts; current user account records are untouched.
CREATE TABLE IF NOT EXISTS market_bot_settings (
 id INTEGER PRIMARY KEY CHECK (id=1), enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
 max_trades_per_tick INTEGER NOT NULL DEFAULT 3 CHECK (max_trades_per_tick BETWEEN 1 AND 6),
 cooldown_seconds INTEGER NOT NULL DEFAULT 180 CHECK (cooldown_seconds BETWEEN 120 AND 3600),
 updated_at TEXT NOT NULL, updated_by TEXT
);
INSERT OR IGNORE INTO market_bot_settings(id,enabled,max_trades_per_tick,cooldown_seconds,updated_at,updated_by) VALUES(1,1,3,180,CURRENT_TIMESTAMP,NULL);
CREATE TABLE IF NOT EXISTS market_bot_accounts (
 bot_id TEXT PRIMARY KEY, name TEXT NOT NULL, strategy TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)), cash REAL NOT NULL DEFAULT 10000,
 holdings_json TEXT NOT NULL DEFAULT '{}', history_json TEXT NOT NULL DEFAULT '[]',
 trade_count INTEGER NOT NULL DEFAULT 0, last_trade_at TEXT, last_error TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_bot_trades (
 id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, symbol TEXT NOT NULL,
 side TEXT NOT NULL CHECK (side IN ('buy','sell')), quantity INTEGER NOT NULL,
 price REAL NOT NULL, notional REAL NOT NULL, fee REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_bots_schedule ON market_bot_accounts(enabled,last_trade_at,bot_id);
CREATE INDEX IF NOT EXISTS idx_market_bot_trades_created ON market_bot_trades(created_at DESC);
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
