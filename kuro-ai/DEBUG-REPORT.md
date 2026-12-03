# KURO AI Brain 0.1.1 — pre-connection debug report

## Fixed

- Session IDs previously accepted up to 128 characters, but the UNON Durable Object action receipt IDs are limited to 80 characters. A session ID of 80 characters could therefore pass session creation and fail only when creating the action ID.
- `createAiSessionContext()` now limits `sessionId` to 63 characters. This guarantees `${sessionId}:${stateVersion}` fits the 80-character transport receipt limit through `Number.MAX_SAFE_INTEGER`.
- Added boundary tests for the 63-character maximum and 80-character generated action ID.
- Added tests for local UNO drawn-card restrictions and stale snapshot handling.

## Verification

- `node --test tests/*.test.mjs`: 27 passed, 0 failed.
- Deterministic property tests: 16,000 decision checks each for UNO, Seven, and Daifugo (48,000 total), across EASY / NORMAL / HARD / EXPERT.
- Additional randomized fuzz run: 48,000 UNO, 48,000 Seven, and 48,000 Daifugo decisions checked against legal-action validators.
- `node --check` passed for every `.mjs` file.

## Scope

- No existing game source, matchmaking, SDK, Supabase functions, or Cloudflare Worker was changed.
- No connection to KURO GAMES, Supabase, Cloudflare runtime, Aiven, or Valkey was made.
- No live end-to-end test was run; that still requires the trusted AI identity/ticket and private UNO key flow.
