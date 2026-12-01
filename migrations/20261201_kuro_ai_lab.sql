-- Dedicated KURO AI LAB data plane. Every table is namespaced and isolated from production matchmaking, rankings and player data.
CREATE TABLE IF NOT EXISTS kuro_ai_lab_experiments (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  game_id TEXT NOT NULL CHECK(game_id IN ('4ccccb72-d5db-4098-a7d4-1c28a0755e7b','2eb37847-1b7e-43e4-ad98-901d5b830ac4')),
  status TEXT NOT NULL CHECK(status IN ('running','paused','stopped','completed','failed')),
  target_games INTEGER NOT NULL CHECK(target_games BETWEEN 1 AND 500),
  concurrency INTEGER NOT NULL DEFAULT 1 CHECK(concurrency BETWEEN 1 AND 4),
  agents_json TEXT NOT NULL,
  rules_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_kuro_ai_lab_experiments_status
  ON kuro_ai_lab_experiments(status,created_at);

CREATE TABLE IF NOT EXISTS kuro_ai_lab_matches (
  id TEXT PRIMARY KEY NOT NULL,
  experiment_id TEXT NOT NULL,
  match_index INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  room_id TEXT,
  agent_ids_json TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK(status IN ('queued','running','paused','completed','failed','stopped')),
  turn_count INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  error_code TEXT,
  lease_owner TEXT,
  lease_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT,
  UNIQUE(experiment_id,match_index)
);
CREATE INDEX IF NOT EXISTS idx_kuro_ai_lab_matches_work
  ON kuro_ai_lab_matches(experiment_id,status,match_index);
CREATE INDEX IF NOT EXISTS idx_kuro_ai_lab_matches_lease
  ON kuro_ai_lab_matches(status,lease_until);

CREATE TABLE IF NOT EXISTS kuro_ai_lab_events (
  id TEXT PRIMARY KEY NOT NULL,
  experiment_id TEXT NOT NULL,
  match_id TEXT,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kuro_ai_lab_events_experiment
  ON kuro_ai_lab_events(experiment_id,created_at DESC);

-- Sandboxed copies of the tiny subset of game tables required by the authoritative game reducers.
-- The API rewrites SQL table names to these tables before invoking the real game logic.
CREATE TABLE IF NOT EXISTS kuro_ai_lab_rooms (
  id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  host_user_id TEXT,
  max_players INTEGER NOT NULL,
  player_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  game_data TEXT,
  game_data_updated_at TEXT
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_room_members (
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL,
  avatar_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  official_follow_initialized INTEGER NOT NULL DEFAULT 1,
  kuro_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_sevens_sessions (
  room_id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  session_state TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_sevens_votes (
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  ready INTEGER NOT NULL,
  start_vote INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_queue (
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('waiting','matched')),
  room_id TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  matched_at TEXT,
  match_rule TEXT NOT NULL DEFAULT 'official',
  acknowledged_at TEXT,
  PRIMARY KEY(game_id,user_id)
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_daifugo_sessions (
  room_id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  session_state TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_daifugo_ready (
  room_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  is_ready INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS kuro_ai_lab_daifugo_receipts (
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  result_json TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(room_id,user_id,action_id)
);
