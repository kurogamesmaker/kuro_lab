import test from "node:test";
import assert from "node:assert/strict";
import {
  GAME_IDS,
  createAiSessionContext,
  createSeededRandom,
  createAiActionId,
} from "../kuro-ai/index.mjs";

test("AI Brain exposes only the three online game adapters", () => {
  assert.equal(GAME_IDS.uno, "faa155cb-2143-4361-9a96-dc759d334e46");
  assert.equal(GAME_IDS.sevens, "4ccccb72-d5db-4098-a7d4-1c28a0755e7b");
  assert.equal(GAME_IDS.daifugo, "2eb37847-1b7e-43e4-ad98-901d5b830ac4");
});

test("trusted runner session context preserves server-issued match identifiers", () => {
  const session = createAiSessionContext({
    gameId: GAME_IDS.uno,
    sessionId: "smoke-session-0001",
    matchId: "match-smoke-0001",
    roomId: "room-smoke-0001",
    playerId: "ai-player-smoke-0001",
    difficulty: "hard",
  });
  assert.equal(session.gameId, GAME_IDS.uno);
  assert.equal(session.sessionId, "smoke-session-0001");
  assert.equal(session.matchId, "match-smoke-0001");
  assert.equal(session.roomId, "room-smoke-0001");
  assert.equal(session.playerId, "ai-player-smoke-0001");
  assert.equal(session.difficulty, "hard");
});

test("session context rejects unsupported games and invalid identity data", () => {
  assert.throws(() => createAiSessionContext({
    gameId: "00000000-0000-4000-8000-000000000000",
    sessionId: "session",
    matchId: "match",
    roomId: "room",
    playerId: "player",
  }));
  assert.throws(() => createAiSessionContext({
    gameId: GAME_IDS.uno,
    sessionId: "x".repeat(64),
    matchId: "match",
    roomId: "room",
    playerId: "player",
  }));
});

test("deterministic random and action IDs are reproducible and bounded", () => {
  const a = createSeededRandom("kuro-ai-smoke-seed");
  const b = createSeededRandom("kuro-ai-smoke-seed");
  assert.equal(a(), b());
  assert.equal(a(), b());
  const session = createAiSessionContext({
    gameId: GAME_IDS.uno,
    sessionId: "smoke-session-0001",
    matchId: "match-smoke-0001",
    roomId: "room-smoke-0001",
    playerId: "ai-player-smoke-0001",
    difficulty: "normal",
  });
  const actionId = createAiActionId(session, 1);
  assert.equal(typeof actionId, "string");
  assert.ok(actionId.length > 0 && actionId.length <= 80);
});
