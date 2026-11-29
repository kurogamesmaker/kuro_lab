-- Dedicated authoritative D1 queue for Daifugo random matchmaking.
CREATE TABLE IF NOT EXISTS kuro_d1_matchmaking_queue (
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('waiting','matched')),
  room_id TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  matched_at TEXT,
  match_rule TEXT NOT NULL DEFAULT 'official',
  PRIMARY KEY (game_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_kuro_d1_matchmaking_game_status_seen
  ON kuro_d1_matchmaking_queue(game_id, status, last_seen_at);

CREATE INDEX IF NOT EXISTS idx_kuro_d1_matchmaking_room
  ON kuro_d1_matchmaking_queue(game_id, room_id, status);
