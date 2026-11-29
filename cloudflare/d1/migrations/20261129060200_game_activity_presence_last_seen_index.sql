-- Accelerate 75-second expiry cleanup for live game activity heartbeat rows.
CREATE INDEX IF NOT EXISTS idx_kuro_presence_last_seen
  ON game_activity_presence(last_seen_at);
