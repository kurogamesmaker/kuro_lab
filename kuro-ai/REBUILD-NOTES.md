# KURO AI Brain — rebuilt from live KURO GAMES rules

## Recovery note

The former `kuro-ai-source.tar.gz` in the old pre-integration branch is corrupt. The original archive and its extracted modules were not present in the current `main` branch. This branch therefore contains a clean-room reconstruction, not a byte-for-byte recovery of the old source.

## Source of truth

The game-specific legality rules were checked against the current production code:

- UNON: `online-room-worker.js`, exported `UNON_RULES`; the acting participant's private hand comes from its own decrypted private snapshot. Official mode plays one card; local mode permits same-value groups and draw-card stacking. Local mode does not permit pass. Existing server code remains authoritative.
- Seven: `kuro-sevens-game-d1.js`; the 7s begin on the board, a card is playable only beside the current frontier, pass is rejected while any card is playable, and a fourth pass causes a bust.
- Daifugo: `kuro-daifugo-game-d1.js`; two players, combinations of 1–4 cards, matching natural ranks with at most one Joker, same-card-count responses, reversal, 8-cut, Joker, and optional Spade-3 counter.

The game implementation itself is still stored in the dedicated Cloudflare D1 `kuro-game-code`; the AI engine source is stored in GitHub as versioned Worker source and is not written into the game-code D1 table.

## What is implemented

`index.mjs` provides:

- Snapshot adapters for UNON, Seven, and Daifugo.
- `chooseAction`, `chooseUnoAction`, `chooseSevensAction`, and `chooseDaifugoAction`.
- Easy / Normal / Hard / Expert selection behavior with deterministic seeded randomness.
- Session context and stable per-turn action IDs.
- Transport descriptors for the existing server action shapes.

This is a rule-based heuristic engine, not a trained ML model or an LLM. It sees only the acting participant's private hand and public opponent state. It never reads or exposes other players' private hands.

## Deliberate integration boundary

This branch does not create an account, sign a participant ticket, insert an AI into a lobby, mutate matchmaking, write to production game D1, or change production Worker/DO code. A trusted server-side runner is still required to provision and authorize the system AI. This is especially important for UNON, whose private hands are delivered via recipient-specific encrypted envelopes.

The existing server action validators remain authoritative. Do not accept a browser-supplied `playerId` as proof of identity. Keep Aiven's `kuro-ai-main.is_enabled` and `engine_enabled` false until the trusted runner and end-to-end human-vs-AI tests are complete.

## Validation

Run:

```sh
node --check kuro-ai/index.mjs
node --check kuro-sevens-game-d1.js
node --check kuro-daifugo-game-d1.js
node --check online-room-worker.js
node --test tests/kuro-ai-rebuilt.test.mjs
```
