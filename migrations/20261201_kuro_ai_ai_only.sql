-- Opt in to autonomous AI-only matches for each release batch.
ALTER TABLE kuro_ai_release_jobs
  ADD COLUMN allow_ai_only INTEGER NOT NULL DEFAULT 0
  CHECK(allow_ai_only IN (0,1));
