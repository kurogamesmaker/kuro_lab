-- Persist independent KURO AI release presets for test bots and regular/permanent bots.
CREATE TABLE IF NOT EXISTS kuro_ai_release_profiles (
  profile_type TEXT PRIMARY KEY NOT NULL CHECK(profile_type IN ('test','permanent')),
  game_id TEXT NOT NULL,
  release_count INTEGER NOT NULL DEFAULT 10 CHECK(release_count BETWEEN 1 AND 1000),
  difficulty TEXT NOT NULL DEFAULT 'normal' CHECK(difficulty IN ('easy','normal','hard','expert')),
  allow_ai_only INTEGER NOT NULL DEFAULT 0 CHECK(allow_ai_only IN (0,1)),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system'
);

INSERT OR IGNORE INTO kuro_ai_release_profiles(
  profile_type,game_id,release_count,difficulty,allow_ai_only,updated_at,updated_by
) VALUES
  ('test','4ccccb72-d5db-4098-a7d4-1c28a0755e7b',10,'normal',0,'2026-12-01T00:00:00.000Z','system'),
  ('permanent','4ccccb72-d5db-4098-a7d4-1c28a0755e7b',10,'normal',0,'2026-12-01T00:00:00.000Z','system');
