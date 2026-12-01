-- Extend the isolated AI Lab to UNON and add private resumable match-state storage.
-- Rebuild the experiment table so the supported game CHECK constraint remains authoritative.
DROP INDEX IF EXISTS idx_kuro_ai_lab_experiments_status;
DROP TABLE IF EXISTS kuro_ai_lab_experiments_v2;
CREATE TABLE kuro_ai_lab_experiments_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  game_id TEXT NOT NULL CHECK(game_id IN (
    'faa155cb-2143-4361-9a96-dc759d334e46',
    '4ccccb72-d5db-4098-a7d4-1c28a0755e7b',
    '2eb37847-1b7e-43e4-ad98-901d5b830ac4'
  )),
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
INSERT INTO kuro_ai_lab_experiments_v2 (
  id,name,game_id,status,target_games,concurrency,agents_json,rules_json,
  created_by,created_at,updated_at,started_at,completed_at,last_error
)
SELECT id,name,game_id,status,target_games,concurrency,agents_json,rules_json,
       created_by,created_at,updated_at,started_at,completed_at,last_error
FROM kuro_ai_lab_experiments;
DROP TABLE kuro_ai_lab_experiments;
ALTER TABLE kuro_ai_lab_experiments_v2 RENAME TO kuro_ai_lab_experiments;
CREATE INDEX IF NOT EXISTS idx_kuro_ai_lab_experiments_status
  ON kuro_ai_lab_experiments(status,created_at);

CREATE TABLE IF NOT EXISTS kuro_ai_lab_match_states (
  match_id TEXT PRIMARY KEY NOT NULL,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
