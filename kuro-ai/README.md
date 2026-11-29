# KURO AI Brain — connection-ready game decision core

This package contains only the game-playing brain and snapshot adapters for the three currently online-enabled KURO GAMES:

| Game | Game ID | Supported rules |
|---|---|---|
| UNO / UNON | `faa155cb-2143-4361-9a96-dc759d334e46` | `official`, `local` |
| 七ならべ | `4ccccb72-d5db-4098-a7d4-1c28a0755e7b` | Existing KURO GAMES rules; 7 anchors, 4th pass is bust |
| 大富豪 | `2eb37847-1b7e-43e4-ad98-901d5b830ac4` | Live match rules supplied in `publicState.rules` |

Gomoku and all offline-only games are deliberately excluded.

## Safety boundary

- Does not modify or call the current matchmaking queue.
- Does not create rooms, matchmaking entries, accounts, credentials, or server-backed sessions. `createAiSessionContext()` only builds local immutable context after a trusted runner has received authorized match identifiers.
- Defines the logical system identity `kuro-ai-main` / `KURO AI`, but does not provision, authenticate, or impersonate an account.
- Does not connect to KURO GAMES, Supabase, Cloudflare, Aiven, or Valkey.
- Does not expose other players' private hands. Adapters only accept the acting player's private `hand` and public opponent metadata.
- Every selected move must still be validated by the existing server-side game implementation when integrated.

The existing matchmaker remains the source of truth. A later session runner should put only one AI into a game's ordinary matchmaking queue at a time; after a match is confirmed, it can enqueue the next independent AI session. That queue/runner is intentionally not part of this brain package.

## API

```js
import {
  adaptUnoSnapshot,
  adaptSevensSnapshot,
  adaptDaifugoSnapshot,
  GAME_IDS,
  chooseAction,
  chooseUnoAction,
  chooseSevensAction,
  chooseDaifugoAction,
  createSeededRandom,
  buildGameSubmission,
  createAiSessionContext,
  createAiActionId,
} from "./kuro-ai/index.mjs";

const session = createAiSessionContext({
  gameId: GAME_IDS.uno,
  sessionId, matchId, roomId, playerId: aiPlayerId,
  difficulty: "hard",
});
const state = adaptUnoSnapshot(unoSnapshot, session.playerId);
const decision = chooseAction({ gameId: state.gameId, state }, {
  difficulty: "hard",
  // Replays the same decision for the same match/session/turn.
  random: createSeededRandom(`${session.matchId}:${session.sessionId}:${state.version ?? 0}`),
});
const submission = buildGameSubmission(state.gameId, decision, {
  roomId: session.roomId,
  actionId: createAiActionId(session, state.version ?? 0),
});
```

Every decision has this shape:

```js
{
  action: { type: "play" | "draw" | "pass" | "uno" | "wait" | "none", ... },
  reason: "machine-readable-reason",
  score: 12.5, // null when not scored
  meta: {}
}
```

### UNO action mapping

- `play`: call the existing UNO action API with `{ type: "play", cardIds, color? }`.
- `draw`: call the existing UNO action API with `{ type: "draw" }`.
- `pass`: call the existing UNO action API with `{ type: "pass" }`.
- `uno`: call the existing UNO action API with `{ type: "uno" }`.
- `wait` / `none`: do not submit an action.

UNO's current `ruleMode` is read from the authoritative snapshot. The browser SDK's `getUnoSnapshot()` response is wrapped as `{ ok, active, patch }`; before passing it to `adaptUnoSnapshot`, the caller must run the same private-envelope decryption/merge step used by the current UNO client and pass the resulting `{ public, private, version }` snapshot. The private envelope is encrypted for the joined participant's key, so a trusted AI runner needs its own participant key lifecycle; the brain intentionally does not bypass that security boundary. The engine selects one card for `official`, and legal equal-value groups / draw stacks for `local`; it applies the existing local no-pass and drawn-card restrictions when generating moves. The existing server-side `UNON_RULES.applyAction` remains the final authority.

### 七ならべ action mapping

- `play`: call `sevens_game_action` with `{ gameAction: "play", suit, rank }`.
- `pass`: call `sevens_game_action` with `{ gameAction: "pass" }`.
- `wait` / `none`: do not submit an action.

The brain uses KURO GAMES' board indexing (suit 0–3, rank 1–13, rank 7 already placed), adjacent-to-7 placement, and pass restriction (pass only when no card is playable). It handles the existing 4th-pass bust as a server-side rule; it does not attempt an illegal pass to avoid it.

### 大富豪 action mapping

- `play`: call `submitDaifugoGameAction(roomId, "play", cardIds)`.
- `pass`: call `submitDaifugoGameAction(roomId, "pass", [])`.
- `wait` / `none`: do not submit an action.

The engine reads the actual `publicState.rules` for Revolution, 8-cut, Joker, and Spade-3 counter. It uses the server's combo limits (1–4 cards, same natural rank, at most one Joker), same-card-count response, revolution direction, server-selected first player (the opening card is free), and Joker / Spade-3 comparison.

## Difficulties

All three games support `easy`, `normal`, `hard`, and `expert`. Difficulty changes strategy, not the legal-move rules. Easy is less strategic; expert evaluates additional hand continuation / retained combinations. Randomness can be made reproducible using `createSeededRandom`. The current brain is a rule-based heuristic engine, not a trained ML model or an LLM; its evaluation weights can be tuned later using match data.

## Test

No third-party package is required. From the repository root, unpack the separate test archive and run:

```bash
tar -xzf kuro-ai/kuro-ai-source.tar.gz -C .
tar -xzf kuro-ai/kuro-ai-tests.tar.gz -C .
node --test tests/*.test.mjs
```

The engine modules are in `kuro-ai/` (the source archive at `kuro-ai/kuro-ai-source.tar.gz` can be extracted from the repository root if needed).

## Debug verification (0.1.1)

- 27 automated tests pass.
- Deterministic property checks validate 16,000 decisions per game (48,000 total) against the online action rules for all four difficulty levels.
- All `.mjs` source and test files pass `node --check`.
- The session receipt identifier length mismatch found during debugging is fixed and covered by a maximum-boundary test.

The session context limits `sessionId` to 63 characters so `${sessionId}:${stateVersion}` always fits the current UNON Durable Object's 80-character action receipt limit, including the largest safe integer version. `matchId`, `roomId`, and `playerId` may be up to 128 characters.

## Integration still required later

The brain is ready to be called by a trusted server-side AI session runner. `createAiSessionContext()` fixes the logical identity to `kuro-ai-main` and requires match-specific identifiers supplied by the trusted runner; it does not issue, persist, or authenticate those identifiers or create the system account. The following are intentionally not implemented here:

1. Creating/provisioning the single `kuro-ai-main` system identity and trusted server ticket flow.
2. Joining the existing UNO / Seven / Daifugo matchmaking APIs as a verified system participant.
3. The one-waiting-AI scheduler and per-match session lifecycle.
4. Persisting sessions / match outcomes to the existing isolated Aiven PostgreSQL and Valkey services.
5. Deployment, secrets, connection to KURO GAMES, and end-to-end real-user match tests.

Do not use a browser-only or client-supplied `playerId` as authentication. The later runner must authenticate the system AI on the server and allow the existing game server to authorize its actions just like any other valid match member, without changing current matchmaking behavior.