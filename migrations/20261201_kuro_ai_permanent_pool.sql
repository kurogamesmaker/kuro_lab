-- Idempotent separate settings table for the always-on permanent AI pool.
CREATE TABLE IF NOT EXISTS kuro_ai_permanent_pool_settings (
  game_id TEXT PRIMARY KEY NOT NULL,
  pool_enabled INTEGER NOT NULL DEFAULT 0 CHECK(pool_enabled IN (0,1)),
  target_count INTEGER NOT NULL DEFAULT 10 CHECK(target_count BETWEEN 0 AND 1000),
  difficulty TEXT NOT NULL DEFAULT 'normal' CHECK(difficulty IN ('easy','normal','hard','expert')),
  allow_ai_only INTEGER NOT NULL DEFAULT 0 CHECK(allow_ai_only IN (0,1)),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system'
);
