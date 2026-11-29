-- Cloudflare D1 becomes the primary password credential store.
-- Existing users migrate lazily after one successful legacy-password login.
ALTER TABLE kuro_auth_gate_tokens ADD COLUMN auth_completed_at TEXT;
CREATE TABLE IF NOT EXISTS kuro_auth_credentials (
  user_id TEXT PRIMARY KEY,
  username_norm TEXT NOT NULL UNIQUE,
  email_norm TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  algorithm TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS kuro_auth_credentials_email_idx ON kuro_auth_credentials(email_norm);
