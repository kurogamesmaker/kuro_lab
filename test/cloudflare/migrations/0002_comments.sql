PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY, post_id TEXT NOT NULL, parent_id TEXT, author_id TEXT NOT NULL, body TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_comments_post_created ON comments(post_id,created_at ASC);
CREATE INDEX IF NOT EXISTS idx_comments_parent_created ON comments(parent_id,created_at ASC);
CREATE TABLE IF NOT EXISTS comment_edits(id TEXT PRIMARY KEY,comment_id TEXT NOT NULL,editor_id TEXT NOT NULL,body TEXT NOT NULL,edited_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS comment_reports(id TEXT PRIMARY KEY,comment_id TEXT NOT NULL,reporter_id TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'received',created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_comment_reports_status ON comment_reports(status,created_at DESC);