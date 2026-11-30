CREATE TABLE IF NOT EXISTS kuro_ai_runtime_settings (
  config_id TEXT PRIMARY KEY NOT NULL CHECK (config_id = 'global'),
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kuro_ai_settings_audit (
  id TEXT PRIMARY KEY NOT NULL,
  settings_json TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_settings_audit_created
  ON kuro_ai_settings_audit(created_at DESC);

CREATE TABLE IF NOT EXISTS kuro_ai_active_rooms (
  game_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing')),
  reserved_at TEXT NOT NULL,
  PRIMARY KEY (game_id, room_id)
);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_active_rooms_global
  ON kuro_ai_active_rooms(reserved_at);

CREATE INDEX IF NOT EXISTS idx_kuro_ai_active_rooms_game
  ON kuro_ai_active_rooms(game_id, reserved_at);
