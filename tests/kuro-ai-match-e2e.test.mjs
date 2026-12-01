import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;

import { Room, UNON_RULES } from "../online-room-worker.js";
import { runKuroAiD1TurnLoop, KURO_AI_PLAYER_ID } from "../kuro-ai/d1-runner.mjs";
import { defaultKuroAiSettings, readKuroAiRuntimeSettings, getKuroAiGameSettings, cleanupKuroAiActiveRooms } from "../kuro-ai/runtime-config.mjs";
import { runKuroAiAutonomousMatches } from "../worker.js";

const GAME = Object.freeze({
  unon: "faa155cb-2143-4361-9a96-dc759d334e46",
  sevens: "4ccccb72-d5db-4098-a7d4-1c28a0755e7b",
  daifugo: "2eb37847-1b7e-43e4-ad98-901d5b830ac4",
});
const BOT_A = KURO_AI_PLAYER_ID;
const BOT_B = "00000000-0000-4000-8000-0000000000a2";
const ROOM_ID = "11111111-1111-4111-8111-111111111111";

function makeRuntimeSettings(gameId) {
  const settings = defaultKuroAiSettings(true);
  settings.maxConcurrentRooms = 8;
  settings.games = settings.games.map(game => ({
    ...game,
    enabled: true,
    difficulty: "normal",
    maxConcurrentRooms: 8,
    maxAiPerRoom: game.gameId === GAME.unon ? 1 : 2,
  }));
  if (gameId) {
    settings.games = settings.games.map(game => game.gameId === gameId
      ? { ...game, enabled: true, maxAiPerRoom: 2 }
      : game);
  }
  return settings;
}

function makeUnonSettingsDb() {
  const settings = makeRuntimeSettings();
  const active = new Map();
  return {
    active,
    prepare(sql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async first() {
          if (sql.includes("kuro_ai_runtime_settings")) {
            return { settings_json: JSON.stringify(settings) };
          }
          if (sql.includes("kuro_ai_active_rooms")) {
            return active.has(params[1]) ? { room_id: params[1] } : null;
          }
          return null;
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO kuro_ai_active_rooms")) {
            if (active.has(params[1])) return { meta: { changes: 0 } };
            active.set(params[1], { gameId: params[0], status: "waiting" });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("DELETE FROM kuro_ai_active_rooms")) {
            return { meta: { changes: active.delete(params[1]) ? 1 : 0 } };
          }
          if (sql.includes("UPDATE kuro_ai_active_rooms")) {
            const row = active.get(params[2]);
            if (row) row.status = params[0];
            return { meta: { changes: row ? 1 : 0 } };
          }
          return { meta: { changes: 0 } };
        },
      };
    },
  };
}

function makeStorage() {
  const values = new Map();
  return {
    values,
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, structuredClone(value)); },
    async setAlarm() {},
    async deleteAlarm() {},
    async deleteAll() { values.clear(); },
  };
}

async function makePlayerKeys() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]
  );
  return {
    pub: await crypto.subtle.exportKey("jwk", pair.publicKey),
    privateKey: pair.privateKey,
  };
}

test("UNON host lobby adds KURO AI, starts a match, and the server AI finishes its turn through UNON_RULES", async () => {
  const database = makeUnonSettingsDb();
  const storage = makeStorage();
  const state = {
    id: { toString: () => ROOM_ID },
    storage,
    waitUntil() {},
  };
  const room = new Room(state, {
    KURO_GAME_ONLINE_DB: database,
    TICKET_SECRET: "unon-e2e-test-ticket-secret-which-is-long-enough",
  });
  room.loaded = true;
  room.gameId = GAME.unon;
  room.roomId = ROOM_ID;
  const hostKeys = await makePlayerKeys();
  room.data.state = {
    phase: "lobby",
    ruleMode: "official",
    players: [{
      id: "human-host",
      name: "E2E Host",
      pub: hostKeys.pub,
      ready: true,
      start: true,
    }],
  };

  const sent = [];
  const socket = { send(payload) { sent.push(JSON.parse(payload)); } };
  const host = { id: "human-host", name: "E2E Host", gameId: GAME.unon, roomId: ROOM_ID, isHost: true };
  room.sockets.set(socket, host);

  await room.onMessage(socket, host, JSON.stringify({
    type: "unon-ai-join",
    requestId: "e2e-ai-join",
    difficulty: "normal",
  }));
  const join = sent.filter(item => item.type === "unon-result").at(-1)?.result;
  assert.equal(join?.ok, true, "the actual Durable Object AI join handler must accept the host");
  assert.equal(join.aiOpponent.userId, BOT_A);
  assert.equal(room.data.state.players.length, 2);
  assert.equal(room.data.state.players[1].ready, true);
  assert.equal(room.data.state.players[1].start, true);

  await room.onMessage(socket, host, JSON.stringify({
    type: "unon-start",
    requestId: "e2e-start",
    ruleMode: "official",
  }));
  const start = sent.filter(item => item.type === "unon-result").at(-1)?.result;
  assert.equal(start?.ok, true);
  assert.equal(room.data.unonGame.phase, "playing");
  assert.deepEqual(room.data.unonGame.players.map(player => player.userId), ["human-host", BOT_A]);

  // Use a small, deterministic legal game state after the real room start.
  // The following actions still pass through the production Room message
  // handler, KURO AI brain, and authoritative UNON reducer.
  const game = room.data.unonGame;
  game.players[0].hand = [
    { id: "human-red-2", color: "red", value: "2" },
    { id: "human-blue-3", color: "blue", value: "3" },
    { id: "human-green-4", color: "green", value: "4" },
  ];
  game.players[1].hand = [
    { id: "ai-red-8", color: "red", value: "8" },
  ];
  game.deck = [];
  game.pile = [{ id: "top-red-5", color: "red", value: "5" }];
  game.activeColor = "red";
  game.turn = 0;
  game.direction = 1;
  game.pendingDraw = 0;
  game.drawn = null;
  game.unoPending = null;
  game.result = null;
  game.phase = "playing";
  game.version = 0;

  await room.onMessage(socket, host, JSON.stringify({
    type: "unon-action",
    requestId: "e2e-human-turn",
    actionId: "e2e-human-turn",
    action: { type: "play", cardIds: ["human-red-2"] },
  }));

  assert.equal(room.data.unonGame.phase, "finished");
  assert.equal(room.data.unonGame.result.winnerId, BOT_A);
  assert.equal(room.data.unonGame.result.reason, "win");
  assert.equal(room.data.state.phase, "finished");
  assert.ok(room.data.unonGame.version >= 2);
  assert.equal(database.active.has(ROOM_ID), false, "finished AI matches must release their reserved AI room slot");
  const stored = await storage.get("room-state");
  assert.equal(stored.state.phase, "finished");
});

class MemoryD1 {
  constructor(gameId) {
    this.settings = makeRuntimeSettings(gameId);
    this.rooms = new Map();
    this.members = new Map();
    this.profiles = new Map();
    this.queue = [];
    this.bots = new Map();
    this.jobs = new Map();
    this.jobOptions = new Map();
    this.sevensVotes = new Map();
    this.daifugoReady = new Map();
    this.sevensSessions = new Map();
    this.daifugoSessions = new Map();
    this.daifugoReceipts = new Map();
    this.activeRooms = new Map();
  }

  roomKey(roomId) { return String(roomId); }
  gameRoomKey(gameId, roomId) { return String(gameId) + ":" + String(roomId); }
  botKey(gameId, userId) { return String(gameId) + ":" + String(userId); }
  receiptKey(roomId, userId, actionId) {
    return String(roomId) + ":" + String(userId) + ":" + String(actionId);
  }
  membersFor(roomId) { return this.members.get(this.roomKey(roomId)) || []; }
  sessionFor(gameId, roomId) {
    return gameId === GAME.sevens
      ? this.sevensSessions.get(this.gameRoomKey(gameId, roomId))
      : this.daifugoSessions.get(this.gameRoomKey(gameId, roomId));
  }
  putSession(gameId, roomId, session) {
    const map = gameId === GAME.sevens ? this.sevensSessions : this.daifugoSessions;
    map.set(this.gameRoomKey(gameId, roomId), session);
  }
  prepare(sql) {
    const db = this;
    const query = String(sql).replace(/\s+/g, " ").trim();
    let params = [];
    const statement = {
      bind(...values) { params = values; return statement; },
      first() { return db.first(query, params); },
      async all() { return { results: await db.all(query, params) }; },
      run() { return db.run(query, params); },
    };
    return statement;
  }
  async batch(statements) {
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }
  async first(sql, p) {
    if (sql.includes("FROM kuro_ai_runtime_settings")) {
      return { settings_json: JSON.stringify(this.settings) };
    }
    if (sql.startsWith("SELECT 1 AS found FROM kuro_d1_matchmaking_queue")) return null;
    if (sql.includes("FROM kuro_ai_active_rooms")) {
      const active = this.activeRooms.get(this.gameRoomKey(p[0], p[1]));
      return active ? { room_id: p[1] } : null;
    }
    if (sql.includes("SELECT COUNT(*) AS member_count")) {
      const members = this.membersFor(p[0]);
      const votes = members.map(member => this.sevensVotes.get(this.roomKey(p[0]) + ":" + member.user_id));
      return {
        member_count: members.length,
        ready_count: votes.filter(vote => Number(vote?.ready) === 1).length,
        start_count: votes.filter(vote => Number(vote?.start_vote) === 1).length,
      };
    }
    if (sql.includes("FROM game_sevens_room_votes WHERE")) {
      return this.sevensVotes.get(this.roomKey(p[0]) + ":" + String(p[1])) || null;
    }
    if (sql.includes("FROM game_online_rooms")) {
      const room = this.rooms.get(this.roomKey(p[0]));
      if (!room || (p[1] && room.game_id !== p[1])) return null;
      return { ...room };
    }
    if (sql.includes("FROM game_sevens_private_sessions")) {
      const session = this.sevensSessions.get(this.gameRoomKey(GAME.sevens, p[0]));
      return session ? {
        session_state: JSON.stringify(session.state),
        version: session.version,
        updated_at: session.updated_at || null,
      } : null;
    }
    if (sql.includes("FROM game_daifugo_private_sessions")) {
      const session = this.daifugoSessions.get(this.gameRoomKey(GAME.daifugo, p[0]));
      return session ? {
        session_state: JSON.stringify(session.state),
        version: session.version,
      } : null;
    }
    if (sql.includes("FROM game_daifugo_action_receipts")) {
      return this.daifugoReceipts.get(this.receiptKey(p[0], p[1], p[2])) || null;
    }
    if (sql.includes("SELECT 1 AS member FROM game_online_room_members")) {
      const exists = this.membersFor(p[0]).some(member => String(member.user_id) === String(p[1]));
      return exists ? { member: 1 } : null;
    }
    if (sql.includes("FROM game_online_room_members") && sql.includes("user_id=?")) {
      return this.membersFor(p[0]).find(member => String(member.user_id) === String(p[1])) || null;
    }
    return null;
  }
  async all(sql, p) {
    if (sql.startsWith("SELECT q.user_id,q.created_at FROM kuro_d1_matchmaking_queue")) {
      const gameId = p[0];
      const limit = Number(p[1]) || 4;
      return this.queue
        .filter(row => row.game_id === gameId && row.status === "waiting" && row.match_rule === "official")
        .filter(row => {
          const bot = this.bots.get(this.botKey(gameId, row.user_id));
          const job = bot && this.jobs.get(bot.job_id);
          const options = bot && this.jobOptions.get(bot.job_id);
          return bot?.status === "waiting" && job?.status === "active" && options?.allow_ai_only === 1;
        })
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.user_id.localeCompare(b.user_id))
        .slice(0, limit)
        .map(row => ({ user_id: row.user_id, created_at: row.created_at }));
    }
    if (sql.startsWith("SELECT DISTINCT b.game_id,b.room_id FROM kuro_ai_release_bots")) {
      const found = new Map();
      for (const bot of this.bots.values()) {
        const room = bot.room_id && this.rooms.get(this.roomKey(bot.room_id));
        if (bot.status === "playing" && room?.status === "playing") {
          const members = this.membersFor(room.id);
          if (members.length && members.every(member =>
            this.bots.has(this.botKey(room.game_id, member.user_id))
          )) {
            found.set(this.gameRoomKey(bot.game_id, bot.room_id), {
              game_id: bot.game_id, room_id: bot.room_id,
            });
          }
        }
      }
      return [...found.values()];
    }
    if (sql.includes("FROM kuro_ai_release_bots b JOIN kuro_ai_release_jobs")) {
      const gameId = p[0];
      const ids = new Set(p.slice(1).map(String));
      return [...this.bots.values()]
        .filter(bot => bot.game_id === gameId && ids.has(bot.user_id))
        .filter(bot => ["waiting", "matched"].includes(bot.status))
        .filter(bot => ["active", "paused"].includes(this.jobs.get(bot.job_id)?.status))
        .filter(bot => this.jobOptions.get(bot.job_id)?.allow_ai_only === 1)
        .map(bot => ({ ...bot }));
    }
    if (sql.startsWith("SELECT user_id,difficulty,test_mode FROM kuro_ai_release_bots")) {
      const gameId = p[0];
      const ids = new Set(p.slice(1).map(String));
      return [...this.bots.values()]
        .filter(bot => bot.game_id === gameId && ids.has(bot.user_id))
        .map(bot => ({ user_id: bot.user_id, difficulty: bot.difficulty, test_mode: bot.test_mode }));
    }
    if (sql.includes("FROM game_daifugo_room_ready")) {
      const roomId = String(p[0]);
      const gameId = p[1];
      return [...this.daifugoReady.values()]
        .filter(row => row.room_id === roomId && row.game_id === gameId)
        .map(row => ({ user_id: row.user_id, is_ready: row.is_ready }));
    }
    if (sql.includes("FROM game_online_room_members") && sql.includes("LEFT JOIN profiles p")) {
      const roomId = p[0];
      return this.membersFor(roomId).map(member => {
        const profile = this.profiles.get(String(member.user_id)) || {};
        return {
          user_id: member.user_id,
          joined_at: member.joined_at,
          username: profile.username || null,
          display_name: profile.display_name || null,
          kuro_id: profile.kuro_id || null,
          avatar_url: profile.avatar_url || null,
        };
      });
    }
    if (sql.includes("FROM game_online_room_members")) {
      return this.membersFor(p[0]).map(member => ({ ...member }));
    }
    if (sql.includes("FROM profiles WHERE id IN")) {
      const ids = new Set(p.map(String));
      return [...this.profiles.values()].filter(profile => ids.has(String(profile.id))).map(profile => ({ ...profile }));
    }
    return [];
  }
  async run(sql, p) {
    if (sql.startsWith("CREATE TABLE")) return { meta: { changes: 0 } };

    if (sql.startsWith("INSERT INTO game_online_rooms")) {
      let room;
      if (sql.includes("VALUES(?,?,?,?,4,?,'waiting',?,?,?)")) {
        room = {
          id: p[0], game_id: p[1], room_code: p[2], host_user_id: p[3],
          max_players: 4, player_count: Number(p[4]), status: "waiting",
          created_at: p[5], expires_at: p[6], game_data: p[7],
        };
      } else {
        room = {
          id: p[0], game_id: p[1], room_code: p[2], host_user_id: p[3],
          max_players: Number(p[4]), player_count: Number(p[5]), status: "waiting",
          created_at: p[6], expires_at: p[7], game_data: null,
        };
      }
      this.rooms.set(this.roomKey(room.id), room);
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT INTO game_online_room_members") ||
        sql.startsWith("INSERT OR IGNORE INTO game_online_room_members")) {
      const roomId = String(p[0]);
      const members = this.members.get(roomId) || [];
      if (!members.some(member => String(member.user_id) === String(p[1]))) {
        members.push({ room_id: roomId, user_id: p[1], joined_at: p[2], last_seen_at: p[3] || p[2] });
        this.members.set(roomId, members);
        const room = this.rooms.get(roomId);
        if (room) room.player_count = members.length;
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (sql.startsWith("INSERT OR IGNORE INTO profiles")) {
      const profile = { id: p[0], username: p[1], display_name: p[2], kuro_id: p[6] };
      this.profiles.set(String(p[0]), profile);
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE kuro_d1_matchmaking_queue SET status='matched'")) {
      const roomId = p[0], now = p[1], gameId = p[3], ids = new Set(p.slice(4).map(String));
      let changes = 0;
      for (const row of this.queue) {
        if (row.game_id === gameId && row.status === "waiting" && ids.has(row.user_id)) {
          row.status = "matched"; row.room_id = roomId; row.matched_at = now; row.last_seen_at = now;
          changes++;
        }
      }
      return { meta: { changes } };
    }
    if (sql.startsWith("DELETE FROM kuro_d1_matchmaking_queue")) {
      const before = this.queue.length;
      if (sql.includes("user_id=?")) {
        this.queue = this.queue.filter(row =>
          !(row.game_id === p[0] && row.user_id === p[1] && row.room_id === p[2])
        );
      } else {
        this.queue = this.queue.filter(row => !(row.game_id === p[0] && row.room_id === p[1]));
      }
      return { meta: { changes: before - this.queue.length } };
    }
    if (sql.startsWith("INSERT OR IGNORE INTO kuro_ai_active_rooms")) {
      const key = this.gameRoomKey(p[0], p[1]);
      if (this.activeRooms.has(key)) return { meta: { changes: 0 } };
      this.activeRooms.set(key, { game_id: p[0], room_id: p[1], status: "waiting", reserved_at: p[2] });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("DELETE FROM kuro_ai_active_rooms")) {
      if (sql.includes("NOT EXISTS")) {
        let changes = 0;
        for (const [key, row] of this.activeRooms) {
          const room = this.rooms.get(this.roomKey(row.room_id));
          const terminal = ["closed", "finished", "cancelled", "expired"].includes(String(room?.status || ""));
          const expired = typeof room?.expires_at === "string" && room.expires_at <= p[1];
          const orphaned = !room || String(room.game_id) !== String(row.game_id);
          if (row.reserved_at < p[0] || terminal || expired || orphaned) {
            this.activeRooms.delete(key);
            changes++;
          }
        }
        return { meta: { changes } };
      }
      if (sql.includes("reserved_at <")) {
        let changes = 0;
        for (const [key, row] of this.activeRooms) {
          if (row.reserved_at < p[0]) { this.activeRooms.delete(key); changes++; }
        }
        return { meta: { changes } };
      }
      return { meta: { changes: this.activeRooms.delete(this.gameRoomKey(p[0], p[1])) ? 1 : 0 } };
    }
    if (sql.startsWith("UPDATE kuro_ai_active_rooms SET status=")) {
      const row = this.activeRooms.get(this.gameRoomKey(p[1], p[2]));
      if (row) row.status = p[0];
      return { meta: { changes: row ? 1 : 0 } };
    }
    if (sql.startsWith("UPDATE kuro_ai_release_bots SET status='matched'")) {
      const roomId = p[0], now = p[1], gameId = p[2], ids = new Set(p.slice(3).map(String));
      let changes = 0;
      for (const bot of this.bots.values()) {
        if (bot.game_id === gameId && ids.has(bot.user_id) && ["waiting", "matched"].includes(bot.status)) {
          bot.status = "matched"; bot.room_id = roomId; bot.updated_at = now; changes++;
        }
      }
      return { meta: { changes } };
    }
    if (sql.startsWith("UPDATE kuro_ai_release_bots SET status='playing'")) {
      const roomId = p[0], now = p[1], gameId = p[2];
      let changes = 0;
      for (const bot of this.bots.values()) {
        if (bot.game_id === gameId && bot.room_id === roomId && bot.status === "matched") {
          bot.status = "playing"; bot.updated_at = now; changes++;
        }
      }
      return { meta: { changes } };
    }
    if (sql.startsWith("UPDATE kuro_ai_release_bots SET status='completed'")) {
      const gameId = p[1], roomId = p[2];
      let changes = 0;
      for (const bot of this.bots.values()) {
        if (bot.game_id === gameId && bot.room_id === roomId && ["matched", "playing"].includes(bot.status)) {
          bot.status = "completed"; bot.updated_at = p[0]; changes++;
        }
      }
      return { meta: { changes } };
    }
    if (sql.startsWith("UPDATE kuro_ai_release_jobs SET status='completed'")) {
      for (const job of this.jobs.values()) {
        const outstanding = [...this.bots.values()].some(bot =>
          bot.job_id === job.id && ["waiting", "matched", "playing"].includes(bot.status)
        );
        if (job.status === "active" && !outstanding) job.status = "completed";
      }
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT INTO game_sevens_room_votes")) {
      const key = this.roomKey(p[0]) + ":" + String(p[1]);
      const previous = this.sevensVotes.get(key) || { room_id: p[0], user_id: p[1], ready: 0, start_vote: 0 };
      const fixedVotes = sql.includes("VALUES(?,?,1,1,?)");
      this.sevensVotes.set(key, {
        ...previous,
        room_id: p[0],
        user_id: p[1],
        ready: Math.max(Number(previous.ready), fixedVotes ? 1 : Number(p[2])),
        start_vote: Math.max(Number(previous.start_vote), fixedVotes ? 1 : Number(p[3])),
        updated_at: fixedVotes ? p[2] : p[4],
      });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT INTO game_daifugo_room_ready")) {
      const fixedReady = sql.includes("VALUES(?,?,?,1,?)");
      const userId = p[2];
      const row = {
        room_id: p[0],
        game_id: p[1],
        user_id: userId,
        is_ready: fixedReady ? 1 : Number(p[3]),
        updated_at: fixedReady ? p[3] : p[4],
      };
      this.daifugoReady.set(this.roomKey(p[0]) + ":" + String(userId), row);
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("DELETE FROM game_sevens_room_votes")) {
      const before = this.sevensVotes.size;
      for (const [key, vote] of this.sevensVotes) if (vote.room_id === p[0]) this.sevensVotes.delete(key);
      return { meta: { changes: before - this.sevensVotes.size } };
    }
    if (sql.startsWith("INSERT OR IGNORE INTO game_sevens_private_sessions")) {
      const roomId = p[0], gameId = p[1], key = this.gameRoomKey(gameId, roomId);
      if (!this.sevensSessions.has(key)) {
        this.sevensSessions.set(key, { state: JSON.parse(p[2]), version: 1, updated_at: p[3] });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (sql.startsWith("INSERT OR IGNORE INTO game_daifugo_private_sessions")) {
      const roomId = p[0], gameId = p[1], key = this.gameRoomKey(gameId, roomId);
      if (!this.daifugoSessions.has(key)) {
        this.daifugoSessions.set(key, { state: JSON.parse(p[2]), version: 1, updated_at: p[3] });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (sql.startsWith("INSERT OR IGNORE INTO game_daifugo_action_receipts")) {
      const key = this.receiptKey(p[0], p[1], p[2]);
      if (this.daifugoReceipts.has(key)) return { meta: { changes: 0 } };
      this.daifugoReceipts.set(key, { result_json: p[3], version: Number(p[4]) });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_sevens_private_sessions SET")) {
      const key = this.gameRoomKey(p[4], p[3]);
      const session = this.sevensSessions.get(key);
      if (!session || Number(session.version) !== Number(p[5])) return { meta: { changes: 0 } };
      session.state = JSON.parse(p[0]); session.version = Number(p[1]); session.updated_at = p[2];
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_daifugo_private_sessions SET")) {
      const key = this.gameRoomKey(p[4], p[3]);
      const session = this.daifugoSessions.get(key);
      const receiptExists = this.daifugoReceipts.has(this.receiptKey(p[6], p[7], p[8]));
      if (!session || Number(session.version) !== Number(p[5]) || !receiptExists) {
        return { meta: { changes: 0 } };
      }
      session.state = JSON.parse(p[0]); session.version = Number(p[1]); session.updated_at = p[2];
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_online_rooms SET game_data=")) {
      const room = this.rooms.get(this.roomKey(p[2]));
      if (!room || room.game_id !== p[3]) return { meta: { changes: 0 } };
      room.game_data = p[0]; room.game_data_updated_at = p[1];
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_online_rooms SET status=CASE WHEN")) {
      const room = this.rooms.get(this.roomKey(p[2]));
      if (!room || room.game_id !== p[3]) return { meta: { changes: 0 } };
      if (Number(p[0]) === 1) room.status = "closed";
      room.game_data_updated_at = p[1];
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_online_rooms SET status='playing'")) {
      const room = this.rooms.get(this.roomKey(p[1]));
      if (!room || room.game_id !== p[2]) return { meta: { changes: 0 } };
      room.status = "playing"; room.game_data_updated_at = p[0];
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_online_rooms SET status=?")) {
      const room = this.rooms.get(this.roomKey(p[2]));
      if (!room || room.game_id !== p[3]) return { meta: { changes: 0 } };
      room.status = p[0]; room.game_data_updated_at = p[1];
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE game_online_room_members SET last_seen_at=")) {
      const room = this.membersFor(p[1]);
      const member = room.find(item => String(item.user_id) === String(p[2]));
      if (member) member.last_seen_at = p[0];
      return { meta: { changes: member ? 1 : 0 } };
    }
    return { meta: { changes: 0 } };
  }
}

test("AI reservation cleanup releases expired, closed, orphaned, and over-age rooms but keeps live rooms", async () => {
  const database = new MemoryD1(GAME.daifugo);
  const now = Date.now();
  const timestamp = offset => new Date(now + offset).toISOString();
  const reserve = (roomId, reservedAt = timestamp(-60_000)) => {
    database.activeRooms.set(database.gameRoomKey(GAME.daifugo, roomId), {
      game_id: GAME.daifugo,
      room_id: roomId,
      status: "playing",
      reserved_at: reservedAt,
    });
  };
  const addRoom = (roomId, status, expiresAt) => database.rooms.set(roomId, {
    id: roomId,
    game_id: GAME.daifugo,
    status,
    expires_at: expiresAt,
  });

  reserve("expired-room");
  addRoom("expired-room", "playing", timestamp(-1_000));
  reserve("closed-room");
  addRoom("closed-room", "closed", timestamp(60 * 60 * 1000));
  reserve("live-room");
  addRoom("live-room", "playing", timestamp(60 * 60 * 1000));
  reserve("orphaned-room");
  reserve("over-age-room", timestamp(-25 * 60 * 60 * 1000));
  addRoom("over-age-room", "playing", timestamp(60 * 60 * 1000));

  const released = await cleanupKuroAiActiveRooms(database, now);

  assert.equal(released, 4);
  assert.equal(database.activeRooms.has(database.gameRoomKey(GAME.daifugo, "expired-room")), false);
  assert.equal(database.activeRooms.has(database.gameRoomKey(GAME.daifugo, "closed-room")), false);
  assert.equal(database.activeRooms.has(database.gameRoomKey(GAME.daifugo, "orphaned-room")), false);
  assert.equal(database.activeRooms.has(database.gameRoomKey(GAME.daifugo, "over-age-room")), false);
  assert.equal(database.activeRooms.has(database.gameRoomKey(GAME.daifugo, "live-room")), true);
});

function seedAutonomousBots(db, gameId) {
  const jobId = "e2e-job-" + gameId;
  const old = new Date(Date.now() - 120000).toISOString();
  db.jobs.set(jobId, { id: jobId, status: "active" });
  db.jobOptions.set(jobId, { job_id: jobId, allow_ai_only: 1 });
  [BOT_A, BOT_B].forEach((userId, index) => {
    db.bots.set(db.botKey(gameId, userId), {
      game_id: gameId,
      user_id: userId,
      job_id: jobId,
      difficulty: index === 0 ? "normal" : "hard",
      test_mode: 1,
      status: "waiting",
      room_id: null,
    });
    db.queue.push({
      game_id: gameId,
      user_id: userId,
      status: "waiting",
      match_rule: "official",
      created_at: old,
      last_seen_at: old,
      room_id: null,
    });
    db.profiles.set(userId, {
      id: userId,
      username: "KURO AI " + (index + 1),
      display_name: "KURO AI " + (index + 1),
      kuro_id: "KURO-AI-" + (index + 1),
    });
  });
  return jobId;
}

async function runAutonomousE2E(gameId) {
  const database = new MemoryD1(gameId);
  const jobId = seedAutonomousBots(database, gameId);
  const runtime = await readKuroAiRuntimeSettings(database);
  const gameSettings = getKuroAiGameSettings(runtime, gameId);
  const candidates = await database.prepare(
    "SELECT q.user_id,q.created_at FROM kuro_d1_matchmaking_queue q " +
    "JOIN kuro_ai_release_bots b ON b.game_id=q.game_id AND b.user_id=q.user_id AND b.status='waiting' " +
    "JOIN kuro_ai_release_jobs j ON j.id=b.job_id AND j.status='active' " +
    "JOIN kuro_ai_release_job_options o ON o.job_id=j.id AND o.allow_ai_only=1 " +
    "WHERE q.game_id=? AND q.status='waiting' AND q.match_rule='official' ORDER BY q.created_at ASC LIMIT ?"
  ).bind(gameId, 4).all();
  const humanWaiting = await database.prepare(
    "SELECT 1 AS found FROM kuro_d1_matchmaking_queue q WHERE q.game_id=? AND q.status='waiting' " +
    "AND q.last_seen_at>=? AND NOT EXISTS(SELECT 1 FROM kuro_ai_release_bots b WHERE b.game_id=q.game_id AND b.user_id=q.user_id) LIMIT 1"
  ).bind(gameId, new Date(Date.now() - 20000).toISOString()).first();
  assert.equal(runtime.enabled, true, "test runtime must enable AI");
  assert.equal(gameSettings.enabled, true, "test game runtime must enable the selected game");
  assert.equal(gameSettings.maxAiPerRoom, 2, "test runtime must allow two bots");
  assert.equal(candidates.results.length, 2, "the isolated fixture must expose both AI queue entries: " + JSON.stringify(candidates));
  assert.equal(humanWaiting, null, "the fixture must not contain a waiting human");
  let totalCreated = 0;
  let latest = null;
  // Daifugo can require many AI turns before its authoritative final state is reached.
  for (let tick = 0; tick < 360; tick++) {
    latest = await runKuroAiAutonomousMatches({ KURO_GAME_ONLINE_DB: database });
    totalCreated += Number(latest.created || 0);
    const bots = [BOT_A, BOT_B].map(userId => database.bots.get(database.botKey(gameId, userId)));
    if (bots.every(bot => bot.status === "completed")) break;
    assert.equal(bots.some(bot => bot.status === "failed"), false,
      "AI-only match must not be marked failed: " + JSON.stringify(bots));
  }

  const bots = [BOT_A, BOT_B].map(userId => database.bots.get(database.botKey(gameId, userId)));
  assert.equal(totalCreated, 1, "two waiting AI queue entries should create exactly one match: " + JSON.stringify({
    latest,
    queue: database.queue,
    bots: [BOT_A, BOT_B].map(userId => database.bots.get(database.botKey(gameId, userId))),
    rooms: [...database.rooms.values()],
    activeRooms: [...database.activeRooms.values()],
  }));
  assert.ok(bots.every(bot => bot.status === "completed"),
    "both AI participants should finish: " + JSON.stringify({
      bots,
      latest,
      session: database.sessionFor(gameId, bots[0]?.room_id),
      room: database.rooms.get(bots[0]?.room_id) || null
    }));
  assert.equal(database.jobs.get(jobId).status, "completed");
  assert.equal(database.activeRooms.size, 0, "completed match should release its AI capacity reservation");

  const roomId = bots[0].room_id;
  const room = database.rooms.get(roomId);
  assert.ok(room, "matchmaking must create a real D1 room record");
  assert.equal(room.status, "closed", "authoritative game completion must close the room");
  const session = database.sessionFor(gameId, roomId);
  assert.ok(session, "game-start action must persist a private match session");
  assert.equal(session.state.public.phase, "finished", "server reducer must finish the match");
  if (gameId === GAME.sevens) {
    assert.deepEqual(new Set(session.state.public.rankingUserIds), new Set([BOT_A, BOT_B]));
  } else {
    assert.deepEqual(new Set(session.state.public.finishOrder), new Set([BOT_A, BOT_B]));
  }
  return { database, room, session, bots, latest };
}

for (const [gameId, gameName] of [
  [GAME.sevens, "七ならべ"],
  [GAME.daifugo, "大富豪"],
]) {
  test(gameName + " autonomous AI queue creates a room, starts both bots, and reaches an authoritative finished result", async () => {
    const match = await runAutonomousE2E(gameId);
    assert.equal(match.room.status, "closed");
    assert.equal(match.session.state.public.phase, "finished");
    assert.equal(match.bots.length, 2);
  });
}
