-- Persist one-shot large-market-move triggers for the shared BOT engine.
-- The table is intentionally idempotent so deployment can safely re-apply it.
CREATE TABLE IF NOT EXISTS market_bot_trigger_state (
 id INTEGER PRIMARY KEY CHECK (id=1),
 market_signature TEXT NOT NULL DEFAULT '',
 last_event_run_at_ms INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO market_bot_trigger_state(
 id,market_signature,last_event_run_at_ms,version,updated_at
) VALUES(1,'',0,1,CURRENT_TIMESTAMP);
