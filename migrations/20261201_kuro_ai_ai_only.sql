-- Per-release-batch AI-only matchmaking option.
-- CREATE TABLE IF NOT EXISTS is safe on every production deploy.
CREATE TABLE IF NOT EXISTS kuro_ai_release_job_options (
  job_id TEXT PRIMARY KEY REFERENCES kuro_ai_release_jobs(id) ON DELETE CASCADE,
  allow_ai_only INTEGER NOT NULL DEFAULT 0 CHECK(allow_ai_only IN (0,1))
);
CREATE INDEX IF NOT EXISTS kuro_ai_release_job_options_ai_only_idx
  ON kuro_ai_release_job_options(allow_ai_only, job_id);
