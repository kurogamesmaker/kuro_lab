CREATE TABLE IF NOT EXISTS kuro_ai_runtime_metrics (
  game_id TEXT PRIMARY KEY NOT NULL,
  total_runs INTEGER NOT NULL DEFAULT 0,
  successful_runs INTEGER NOT NULL DEFAULT 0,
  error_runs INTEGER NOT NULL DEFAULT 0,
  total_actions INTEGER NOT NULL DEFAULT 0,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT 'ok',
  last_error_code TEXT,
  last_error_at TEXT,
  last_success_at TEXT,
  last_duration_ms INTEGER NOT NULL DEFAULT 0,
  total_duration_ms INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TEXT,
  last_run_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_runtime_metrics_last_run
  ON kuro_ai_runtime_metrics(last_run_at DESC);
