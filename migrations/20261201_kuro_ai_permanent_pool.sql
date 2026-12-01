-- Enable the permanent AI pool without changing existing permanent release profiles.
ALTER TABLE kuro_ai_release_profiles ADD COLUMN pool_enabled INTEGER NOT NULL DEFAULT 0 CHECK(pool_enabled IN (0,1));
