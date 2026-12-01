-- KURO SNS engagement, stories, and external profile links.
CREATE TABLE IF NOT EXISTS sns_bookmarks (
  user_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_sns_bookmarks_user_created
  ON sns_bookmarks(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sns_reposts (
  user_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_sns_reposts_post_created
  ON sns_reposts(post_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sns_stories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  media TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sns_stories_active
  ON sns_stories(expires_at, created_at DESC);

CREATE TABLE IF NOT EXISTS sns_profile_links (
  user_id TEXT PRIMARY KEY,
  x_url TEXT,
  instagram_url TEXT,
  discord_url TEXT,
  line_url TEXT,
  updated_at TEXT NOT NULL
);
