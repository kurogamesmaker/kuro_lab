import test from "node:test";
import assert from "node:assert/strict";
import { buildKuroGameActivitySummary } from "../kuro-game-activity-d1.js";

const GAME_A = "11111111-1111-4111-8111-111111111111";
const GAME_B = "22222222-2222-4222-8222-222222222222";
const UNPUBLISHED_GAME = "33333333-3333-4333-8333-333333333333";

test("game activity summary deduplicates users across tabs and queue sources", () => {
  const result = buildKuroGameActivitySummary(
    [
      { id: GAME_A, title: "Game A", category: "action", icon: "🎮" },
      { id: GAME_B, title: "Game B", category: "puzzle", icon: "" }
    ],
    [
      { game_id: GAME_A, user_id: "user-1", guest_id: null, status: "playing", opponent_type: "bot" },
      { game_id: GAME_A, user_id: "user-1", guest_id: null, status: "playing", opponent_type: "human" },
      { game_id: GAME_A, user_id: "user-2", guest_id: null, status: "waiting", opponent_type: "human" },
      { game_id: GAME_A, user_id: null, guest_id: "guest-1", status: "playing", opponent_type: "bot" },
      { game_id: GAME_A, user_id: null, guest_id: "guest-2", status: "playing", opponent_type: "solo" },
      { game_id: UNPUBLISHED_GAME, user_id: "hidden-user", guest_id: null, status: "playing", opponent_type: "bot" }
    ],
    [
      { game_id: GAME_A, user_id: "user-2", status: "waiting" },
      { game_id: GAME_A, user_id: "user-3", status: "waiting" }
    ],
    [
      { game_id: GAME_A, user_id: "user-1", status: "waiting" },
      { game_id: GAME_B, user_id: "user-4", status: "waiting" }
    ],
    "2026-11-29T06:00:00.000Z"
  );

  assert.equal(result.generatedAt, "2026-11-29T06:00:00.000Z");
  assert.deepEqual(result.totals, {
    humanPlayers: 6,
    playing: 3,
    waiting: 3,
    botMatches: 2
  });
  assert.equal(result.games.length, 2);
  assert.deepEqual(result.games[0], {
    id: GAME_A,
    title: "Game A",
    category: "action",
    icon: "🎮",
    humanPlayers: 5,
    playing: 3,
    waiting: 2,
    botMatches: 2
  });
  assert.deepEqual(result.games[1], {
    id: GAME_B,
    title: "Game B",
    category: "puzzle",
    icon: "",
    humanPlayers: 1,
    playing: 0,
    waiting: 1,
    botMatches: 0
  });
});

test("waiting queue does not double-count a user already playing the same game", () => {
  const result = buildKuroGameActivitySummary(
    [{ id: GAME_A, title: "Game A", category: "action" }],
    [{ game_id: GAME_A, user_id: "user-1", status: "playing", opponent_type: "human" }],
    [{ game_id: GAME_A, user_id: "user-1", status: "waiting" }],
    [{ game_id: GAME_A, user_id: "user-1", status: "waiting" }]
  );

  assert.deepEqual(result.totals, {
    humanPlayers: 1,
    playing: 1,
    waiting: 0,
    botMatches: 0
  });
  assert.equal(result.games[0].humanPlayers, 1);
});

test("unpublished games and malformed identities are not exposed in totals", () => {
  const result = buildKuroGameActivitySummary(
    [{ id: GAME_A, title: "Game A", category: "action" }],
    [
      { game_id: GAME_A, user_id: null, guest_id: null, status: "playing", opponent_type: "bot" },
      { game_id: UNPUBLISHED_GAME, user_id: "user-2", guest_id: null, status: "playing", opponent_type: "bot" }
    ],
    [{ game_id: UNPUBLISHED_GAME, user_id: "user-3", status: "waiting" }],
    []
  );

  assert.deepEqual(result.totals, {
    humanPlayers: 0,
    playing: 0,
    waiting: 0,
    botMatches: 0
  });
  assert.equal(result.games[0].humanPlayers, 0);
});
