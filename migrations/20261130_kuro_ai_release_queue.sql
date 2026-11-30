-- KURO AI release queue and synthetic participant registry.
ALTER TABLE kuro_d1_matchmaking_queue
  ADD COLUMN participant_type TEXT NOT NULL DEFAULT 'human';
ALTER TABLE kuro_d1_matchmaking_queue
  ADD COLUMN ai_job_id TEXT;
ALTER TABLE kuro_d1_matchmaking_queue
  ADD COLUMN ai_test_mode INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kuro_d1_matchmaking_queue
  ADD COLUMN ai_difficulty TEXT NOT NULL DEFAULT 'normal';

CREATE INDEX IF NOT EXISTS idx_kuro_matchmaking_ai_release
  ON kuro_d1_matchmaking_queue(game_id,status,participant_type,ai_job_id,created_at);

CREATE TABLE IF NOT EXISTS kuro_ai_release_jobs (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  requested_count INTEGER NOT NULL CHECK(requested_count BETWEEN 1 AND 1000),
  difficulty TEXT NOT NULL CHECK(difficulty IN ('easy','normal','hard','expert')),
  test_mode INTEGER NOT NULL DEFAULT 1 CHECK(test_mode IN (0,1)),
  status TEXT NOT NULL CHECK(status IN ('active','paused','stopped','completed','failed')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  stopped_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_release_jobs_status
  ON kuro_ai_release_jobs(status,created_at);

CREATE TABLE IF NOT EXISTS kuro_ai_release_bots (
  user_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK(status IN ('waiting','matched','playing','completed','stopped','failed')),
  room_id TEXT,
  difficulty TEXT NOT NULL CHECK(difficulty IN ('easy','normal','hard','expert')),
  test_mode INTEGER NOT NULL DEFAULT 1 CHECK(test_mode IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_release_bots_job
  ON kuro_ai_release_bots(job_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_kuro_ai_release_bots_room
  ON kuro_ai_release_bots(game_id,room_id,status);
