CREATE TABLE IF NOT EXISTS kuro_ai_runtime_minute_rollups (
  bucket_start TEXT NOT NULL,
  game_id TEXT NOT NULL,
  run_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  total_duration_ms INTEGER NOT NULL DEFAULT 0,
  max_duration_ms INTEGER NOT NULL DEFAULT 0,
  total_actions INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(bucket_start, game_id)
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_runtime_rollups_bucket
  ON kuro_ai_runtime_minute_rollups(bucket_start DESC);

CREATE TABLE IF NOT EXISTS kuro_ai_runtime_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  action_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_runtime_events_created
  ON kuro_ai_runtime_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_runtime_events_game_created
  ON kuro_ai_runtime_events(game_id, created_at DESC);
