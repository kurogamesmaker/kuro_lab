-- Cloudflare D1 username-authentication preflight gate.
-- Only hashes of client IPs, usernames, and one-time proof tokens are stored.
CREATE TABLE IF NOT EXISTS kuro_auth_gate_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kuro_auth_gate_tokens (
  token_hash TEXT PRIMARY KEY,
  username_hash TEXT NOT NULL,
  auth_action TEXT NOT NULL CHECK (auth_action IN ('login', 'register')),
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);
CREATE INDEX IF NOT EXISTS kuro_auth_gate_tokens_expiry_idx
  ON kuro_auth_gate_tokens(expires_at);
