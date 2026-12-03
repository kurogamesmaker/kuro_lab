CREATE TABLE IF NOT EXISTS post_reactions(user_id TEXT NOT NULL,post_id TEXT NOT NULL,reaction TEXT NOT NULL DEFAULT 'like',created_at INTEGER NOT NULL,PRIMARY KEY(user_id,post_id,reaction));
CREATE INDEX IF NOT EXISTS idx_post_reactions_post ON post_reactions(post_id,reaction);
CREATE TABLE IF NOT EXISTS comment_reactions(user_id TEXT NOT NULL,comment_id TEXT NOT NULL,reaction TEXT NOT NULL DEFAULT 'like',created_at INTEGER NOT NULL,PRIMARY KEY(user_id,comment_id,reaction));
CREATE INDEX IF NOT EXISTS idx_comment_reactions_comment ON comment_reactions(comment_id,reaction);
CREATE TABLE IF NOT EXISTS story_reactions(user_id TEXT NOT NULL,story_id TEXT NOT NULL,reaction TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,story_id));
CREATE TABLE IF NOT EXISTS reaction_types(code TEXT PRIMARY KEY,label TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1);
INSERT OR IGNORE INTO reaction_types(code,label,sort_order) VALUES('like','いいね',1),('heart','ハート',2),('laugh','笑い',3),('wow','すごい',4),('sad','かなしい',5);