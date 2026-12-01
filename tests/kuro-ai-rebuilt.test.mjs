import test from "node:test";
import assert from "node:assert/strict";
import {
  GAME_IDS, createAiSessionContext, createAiActionId, createSeededRandom,
  adaptUnoSnapshot, adaptSevensSnapshot, adaptDaifugoSnapshot, chooseAction,
  chooseUnoAction, chooseSevensAction, chooseDaifugoAction,
  createDaifugoCombination, daifugoBeats, buildGameSubmission,
} from "../kuro-ai/index.mjs";
import { runKuroAiD1TurnLoop, KURO_AI_PLAYER_ID } from "../kuro-ai/d1-runner.mjs";
import { UNON_RULES } from "../online-room-worker.js";
import { buildSevensInitialState, applySevensAction } from "../kuro-sevens-game-d1.js";
import {
  createCombination as serverCreateDaifugoCombination,
  beatsCombination as serverDaifugoBeats,
} from "../kuro-daifugo-game-d1.js";

const AI = "ai-player";
const HUMAN = "human-player";
const fixed = () => 0.99;

function unoState({ ruleMode = "official", hand, top = { id: "top", color: "red", value: "5" },
  activeColor = "red", pendingDraw = 0, drawn = null, unoPending = null, turn = AI } = {}) {
  return adaptUnoSnapshot({
    version: 4,
    public: {
      phase: "playing", ruleMode, players: [
        { userId: AI, handCount: hand.length }, { userId: HUMAN, handCount: 6 },
      ],
      turn, direction: 1, activeColor, top, pendingDraw,
      drawnPending: drawn != null, unoPending,
    },
    private: { [AI]: { hand, drawn } },
  }, AI);
}

function sevensState({ hand, board, currentUserId = AI, playerCount = hand.length } = {}) {
  return adaptSevensSnapshot({
    version: 2,
    publicState: {
      phase: "playing", currentUserId, board,
      players: [{ userId: AI, cardCount: playerCount }, { userId: HUMAN, cardCount: 13 }],
    },
    hand,
  }, AI);
}

function emptySevensBoard() {
  return Array.from({ length: 4 }, () => {
    const row = Array(15).fill(false);
    row[7] = true;
    return row;
  });
}

function daifugoState({ hand, lastPlay = null, revolution = false, rules = {}, currentUserId = AI } = {}) {
  return adaptDaifugoSnapshot({
    version: 8,
    publicState: {
      phase: "playing", currentUserId, rules, lastPlay, revolution,
      players: [{ userId: AI, cardCount: hand.length }, { userId: HUMAN, cardCount: 8 }],
      passedUserIds: [], firstMove: !lastPlay,
    },
    hand,
  }, AI);
}

test("session context and action receipt ID remain within current UNON limits", () => {
  const session = createAiSessionContext({
    gameId: GAME_IDS.uno, sessionId: "s".repeat(63), matchId: "match",
    roomId: "room", playerId: AI, difficulty: "expert",
  });
  assert.equal(session.aiId, "kuro-ai-main");
  assert.equal(session.difficulty, "expert");
  assert.equal(createAiActionId(session, Number.MAX_SAFE_INTEGER).length, 80);
  assert.throws(() => createAiSessionContext({
    gameId: "unknown", sessionId: "s", matchId: "m", roomId: "r", playerId: AI,
  }), /Unsupported/);
});

test("seeded random decisions are repeatable", () => {
  const a = createSeededRandom("same-match-turn");
  const b = createSeededRandom("same-match-turn");
  assert.deepEqual(Array.from({ length: 10 }, a), Array.from({ length: 10 }, b));
});

test("UNO official rule chooses exactly one matching card", () => {
  const state = unoState({ hand: [
    { id: "a", color: "red", value: "2" },
    { id: "b", color: "blue", value: "8" },
    { id: "c", color: "wild", value: "W" },
  ] });
  const decision = chooseUnoAction(state, { difficulty: "expert", random: fixed });
  assert.equal(decision.action.type, "play");
  assert.equal(decision.action.cardIds.length, 1);
  const selected = state.hand.find(card => card.id === decision.action.cardIds[0]);
  assert.ok(selected.color === "red" || selected.color === "wild");
  if (selected.color === "wild") assert.ok(["red", "blue", "yellow", "green"].includes(decision.action.color));
});

test("UNO local rule can group equal values and stack draw cards", () => {
  const grouped = unoState({
    ruleMode: "local",
    hand: [
      { id: "r7", color: "red", value: "7" },
      { id: "b7", color: "blue", value: "7" },
      { id: "g4", color: "green", value: "4" },
    ],
  });
  const groupDecision = chooseUnoAction(grouped, { difficulty: "expert", random: fixed });
  assert.equal(groupDecision.action.type, "play");
  assert.deepEqual(new Set(groupDecision.action.cardIds), new Set(["r7", "b7"]));

  const stack = unoState({
    ruleMode: "local", pendingDraw: 2,
    hand: [
      { id: "d2", color: "red", value: "D2" },
      { id: "w4", color: "wild", value: "W4" },
      { id: "n", color: "blue", value: "9" },
    ],
  });
  const stackDecision = chooseUnoAction(stack, { difficulty: "expert", random: fixed });
  assert.equal(stackDecision.action.type, "play");
  assert.deepEqual(new Set(stackDecision.action.cardIds), new Set(["d2", "w4"]));
});

test("UNO never passes in local mode and declares UNO during the pending window", () => {
  const noPlay = unoState({
    ruleMode: "local",
    hand: [{ id: "b8", color: "blue", value: "8" }],
  });
  assert.equal(chooseUnoAction(noPlay).action.type, "draw");

  const pending = unoState({
    hand: [{ id: "r8", color: "red", value: "8" }],
    unoPending: AI, turn: HUMAN,
  });
  assert.equal(chooseUnoAction(pending).action.type, "uno");
});

test("UNO official pass is only chosen after a drawn card cannot be played", () => {
  const state = unoState({
    hand: [{ id: "b9", color: "blue", value: "9" }],
    activeColor: "red", top: { id: "t", color: "red", value: "2" },
    drawn: "b9",
  });
  assert.equal(chooseUnoAction(state).action.type, "pass");
});

test("Sevens plays a card only at an exposed adjacent frontier", () => {
  const board = emptySevensBoard();
  board[0][8] = true;
  board[2][6] = true;
  const state = sevensState({
    board,
    hand: [{ s: 0, r: 9 }, { s: 2, r: 4 }, { s: 1, r: 7 }],
  });
  const decision = chooseSevensAction(state, { difficulty: "expert", random: fixed });
  assert.deepEqual(decision.action, { type: "play", suit: 0, rank: 9 });
});

test("Sevens passes only when no held card is currently playable", () => {
  const state = sevensState({
    board: emptySevensBoard(),
    hand: [{ s: 0, r: 2 }, { s: 1, r: 12 }],
  });
  assert.equal(chooseSevensAction(state).action.type, "pass");
});

test("Daifugo follows the two-player combination and strength rules", () => {
  const hand = [
    { id: 4, rank: 8, suit: "♠", joker: false },
    { id: 17, rank: 8, suit: "♥", joker: false },
    { id: 30, rank: 8, suit: "♦", joker: false },
    { id: 43, rank: 8, suit: "♣", joker: false },
    { id: 12, rank: 3, suit: "♠", joker: false },
  ];
  const previous = {
    userId: HUMAN, count: 2, comboRank: 7, hasJoker: false,
    cards: [{ id: 0, rank: 7, suit: "♠", joker: false }, { id: 13, rank: 7, suit: "♥", joker: false }],
  };
  const state = daifugoState({ hand, lastPlay: previous });
  const decision = chooseDaifugoAction(state, { difficulty: "expert", random: fixed });
  assert.equal(decision.action.type, "play");
  assert.ok(decision.action.cardIds.length >= 1 && decision.action.cardIds.length <= 4);
  const selected = hand.filter(card => decision.action.cardIds.includes(card.id));
  const combination = createDaifugoCombination(selected);
  assert.ok(combination);
  assert.equal(daifugoBeats(combination, previous, false, false), true);
});

test("Daifugo cannot beat a higher single and chooses pass", () => {
  const state = daifugoState({
    hand: [{ id: 2, rank: 4, suit: "♠", joker: false }],
    lastPlay: {
      userId: HUMAN, count: 1, comboRank: 14, hasJoker: false,
      cards: [{ id: 11, rank: 14, suit: "♣", joker: false }],
    },
  });
  assert.equal(chooseDaifugoAction(state).action.type, "pass");
});

test("Daifugo handles joker and Spade-3 counter as implemented by the server", () => {
  const joker = { id: 52, rank: 16, suit: "", joker: true };
  const spade3 = { id: 0, rank: 3, suit: "♠", joker: false };
  const previousJoker = {
    userId: HUMAN, count: 1, comboRank: 16, hasJoker: true, cards: [joker],
  };
  assert.equal(daifugoBeats(createDaifugoCombination([spade3]), previousJoker, false, true), true);
  assert.equal(daifugoBeats(createDaifugoCombination([{ id: 1, rank: 4, suit: "♥", joker: false }]), previousJoker, false, true), false);
});

test("Daifugo revolution reverses rank comparison", () => {
  const previous = {
    userId: HUMAN, count: 1, comboRank: 12, hasJoker: false,
    cards: [{ id: 9, rank: 12, suit: "♠", joker: false }],
  };
  const lower = createDaifugoCombination([{ id: 1, rank: 6, suit: "♥", joker: false }]);
  assert.equal(daifugoBeats(lower, previous, true, false), true);
  assert.equal(daifugoBeats(lower, previous, false, false), false);
});

test("game dispatcher and transport descriptors are stable", () => {
  const uno = unoState({ hand: [{ id: "1", color: "red", value: "4" }] });
  const decision = chooseAction({ gameId: uno.gameId, state: uno }, { difficulty: "hard", random: fixed });
  const submission = buildGameSubmission(GAME_IDS.uno, decision, { roomId: "room", actionId: "session:4" });
  assert.equal(submission.submit, true);
  assert.equal(submission.roomId, "room");
  assert.equal(submission.action.type, "play");

  const wait = buildGameSubmission(GAME_IDS.uno, { action: { type: "wait" } }, { roomId: "room" });
  assert.equal(wait.submit, false);
  assert.equal(wait.actionId, null);
});

test("random Sevens states never produce an illegal card play", () => {
  const random = createSeededRandom("sevens-property");
  for (let i = 0; i < 500; i++) {
    const board = emptySevensBoard();
    const hand = [];
    const taken = new Set();
    for (let j = 0; j < 8; j++) {
      const suit = Math.floor(random() * 4);
      const rank = Math.floor(random() * 13) + 1;
      if (rank === 7) continue;
      const key = suit + ":" + rank;
      if (taken.has(key)) continue;
      taken.add(key);
      hand.push({ s: suit, r: rank });
    }
    for (let suit = 0; suit < 4; suit++) {
      if (random() < 0.5) board[suit][8] = true;
      if (random() < 0.5) board[suit][6] = true;
    }
    const state = sevensState({ board, hand });
    const decision = chooseSevensAction(state, { difficulty: "expert", random });
    if (decision.action.type === "play") {
      const { suit, rank } = decision.action;
      assert.ok(hand.some(card => card.s === suit && card.r === rank));
      assert.ok(rank < 7 ? board[suit][rank + 1] === true : board[suit][rank - 1] === true);
      assert.notEqual(rank, 7);
    } else {
      assert.equal(decision.action.type, "pass");
      assert.equal(hand.some(card => {
        const { s, r } = card;
        return r !== 7 && board[s]?.[r] !== true && (r < 7 ? board[s]?.[r + 1] === true : board[s]?.[r - 1] === true);
      }), false);
    }
  }
});

test("random Daifugo states only return server-legal combinations", () => {
  const random = createSeededRandom("daifugo-property");
  const suits = ["♠", "♥", "♦", "♣"];
  const deck = [];
  for (let i = 0; i < 52; i++) deck.push({ id: i, rank: 3 + (i % 13), suit: suits[Math.floor(i / 13)], joker: false });
  deck.push({ id: 52, rank: 16, suit: "", joker: true });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  for (let i = 0; i < 400; i++) {
    const hand = deck.slice(i % 30, (i % 30) + 7);
    const opponentCard = { id: 1000 + i, rank: 3 + Math.floor(random() * 13), suit: suits[Math.floor(random() * 4)], joker: false };
    const lastPlay = random() < 0.5 ? null : {
      userId: HUMAN, count: 1, comboRank: opponentCard.rank, hasJoker: false, cards: [opponentCard],
    };
    const state = daifugoState({ hand, lastPlay, revolution: random() < 0.5 });
    const decision = chooseDaifugoAction(state, { difficulty: "expert", random });
    if (decision.action.type === "play") {
      const selected = hand.filter(card => decision.action.cardIds.includes(card.id));
      assert.equal(selected.length, decision.action.cardIds.length);
      assert.ok(createDaifugoCombination(selected));
      assert.ok(!lastPlay || daifugoBeats(createDaifugoCombination(selected), lastPlay, state.revolution, state.rules.spade3 === true));
    } else {
      assert.ok(lastPlay);
    }
  }
});


test("UNON strategy versions produce legal actions under official and local rules", () => {
  for (const ruleMode of ["official", "local"]) {
    for (const version of ["baseline-v1", "tempo-v2", "control-v2"]) {
      const random = createSeededRandom("server-unon-" + ruleMode);
      const game = UNON_RULES.createGame({
        players: [
          { userId: "00000000-0000-4000-8000-000000000001", name: "KURO AI" },
          { userId: "00000000-0000-4000-8000-000000000002", name: "Human" },
        ],
        rng: () => random(),
        ruleMode,
      });
      const actor = game.players[game.turn].userId;
      const snapshot = UNON_RULES.split(game);
      const state = adaptUnoSnapshot(snapshot, actor);
      const decision = chooseUnoAction(state, { difficulty: "expert", version, random });
      assert.ok(["play", "draw", "pass", "uno"].includes(decision.action.type));
      assert.equal(decision.meta.strategyVersion, version);
      const result = UNON_RULES.applyAction(game, actor, decision.action, { rng: () => random() });
      assert.equal(result.ok, true, ruleMode + " " + version + " decision rejected: " + String(result.code || result.error));
    }
  }
});

test("Sevens decisions are accepted by the current authoritative action reducer", () => {
  const random = createSeededRandom("server-sevens");
  const playerIds = [
    "00000000-0000-4000-8000-000000000011",
    "00000000-0000-4000-8000-000000000012",
  ];
  const initial = buildSevensInitialState(playerIds.map((userId, index) => ({
    userId, displayName: index ? "Human" : "KURO AI",
  })), max => Math.floor(random() * max));
  const actor = playerIds[0];
  const state = adaptSevensSnapshot({
    publicState: initial.public,
    hand: initial.hands[actor],
    version: 1,
  }, actor);
  const decision = chooseSevensAction(state, { difficulty: "expert", random });
  const result = applySevensAction(
    initial, actor, decision.action.type, decision.action.suit, decision.action.rank, 2
  );
  assert.equal(result.state.public.phase === "playing" || result.state.public.phase === "finished", true);
  assert.ok(result.delta);
});

test("Daifugo selected combinations pass the current server combination validators", () => {
  const hand = [
    { id: 4, rank: 8, suit: "♠", joker: false },
    { id: 17, rank: 8, suit: "♥", joker: false },
    { id: 30, rank: 8, suit: "♦", joker: false },
    { id: 43, rank: 8, suit: "♣", joker: false },
    { id: 12, rank: 3, suit: "♠", joker: false },
    { id: 52, rank: 16, suit: "", joker: true },
  ];
  const previous = {
    userId: HUMAN, count: 2, comboRank: 7, hasJoker: false,
    cards: [{ id: 0, rank: 7, suit: "♠", joker: false }, { id: 13, rank: 7, suit: "♥", joker: false }],
  };
  const state = daifugoState({ hand, lastPlay: previous });
  const decision = chooseDaifugoAction(state, { difficulty: "expert", random: fixed });
  assert.equal(decision.action.type, "play");
  const selected = hand.filter(card => decision.action.cardIds.includes(card.id));
  const serverCombo = serverCreateDaifugoCombination(selected);
  assert.equal(
    serverDaifugoBeats({ ...serverCombo, cards: selected }, previous, false, false),
    true
  );
});


test("server-only D1 runner acts only when the AI itself owns the turn", async () => {
  const board = emptySevensBoard();
  board[1][8] = true;
  const snapshot = {
    ok: true,
    version: 5,
    publicState: {
      phase: "playing",
      currentUserId: KURO_AI_PLAYER_ID,
      board,
      players: [
        { userId: KURO_AI_PLAYER_ID, cardCount: 1 },
        { userId: HUMAN, cardCount: 12 },
      ],
    },
    hand: [{ s: 1, r: 9 }],
  };
  let submitted = null;
  const result = await runKuroAiD1TurnLoop({
    gameId: GAME_IDS.sevens,
    roomId: "room-1",
    playerId: KURO_AI_PLAYER_ID,
    difficulty: "expert",
    maxActions: 1,
    loadState: async () => snapshot,
    submitAction: async args => {
      submitted = args;
      return { ok: true, version: 6 };
    },
  });
  assert.equal(result.status, "action_limit");
  assert.deepEqual(submitted.action, { type: "play", suit: 1, rank: 9 });

  const waiting = await runKuroAiD1TurnLoop({
    gameId: GAME_IDS.sevens,
    roomId: "room-1",
    playerId: KURO_AI_PLAYER_ID,
    loadState: async () => ({ ...snapshot, publicState: { ...snapshot.publicState, currentUserId: HUMAN } }),
    submitAction: async () => { throw new Error("must not submit when it is not the AI turn"); },
  });
  assert.equal(waiting.status, "not_ai_turn");
  assert.equal(waiting.actions.length, 0);
});

test("server-only D1 runner chooses a legal Daifugo action and stops after one turn", async () => {
  const hand = [
    { id: 4, rank: 8, suit: "♠", joker: false },
    { id: 17, rank: 8, suit: "♥", joker: false },
    { id: 30, rank: 3, suit: "♦", joker: false },
  ];
  const snapshot = {
    ok: true,
    version: 3,
    publicState: {
      phase: "playing",
      currentUserId: KURO_AI_PLAYER_ID,
      rules: { revolution: false, eight: true, joker: true, spade3: true },
      lastPlay: {
        userId: HUMAN,
        count: 1,
        comboRank: 4,
        hasJoker: false,
        cards: [{ id: 0, rank: 4, suit: "♠", joker: false }],
      },
      revolution: false,
      players: [
        { userId: KURO_AI_PLAYER_ID, cardCount: 3 },
        { userId: HUMAN, cardCount: 7 },
      ],
      passedUserIds: [],
    },
    hand,
  };
  let submitCount = 0;
  const result = await runKuroAiD1TurnLoop({
    gameId: GAME_IDS.daifugo,
    roomId: "room-2",
    playerId: KURO_AI_PLAYER_ID,
    difficulty: "hard",
    maxActions: 1,
    loadState: async () => snapshot,
    submitAction: async ({ action }) => {
      submitCount++;
      assert.equal(action.type, "play");
      const cards = hand.filter(card => action.cardIds.includes(card.id));
      assert.ok(createDaifugoCombination(cards));
      assert.ok(daifugoBeats(createDaifugoCombination(cards), snapshot.publicState.lastPlay, false, true));
      return { ok: true, version: 4, completedResults: [{ winnerId: KURO_AI_PLAYER_ID, placement: 1 }] };
    },
  });
  assert.equal(result.status, "action_limit");
  assert.equal(submitCount, 1);
  assert.deepEqual(result.lastActionResult.completedResults, [{ winnerId: KURO_AI_PLAYER_ID, placement: 1 }]);
});
