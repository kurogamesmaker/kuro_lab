import test from "node:test";
import assert from "node:assert/strict";
import {
  createKuroAiLabDatabase,
  handleKuroAiLab,
  simulateKuroAiLabUnonMatch
} from "../kuro-ai/lab.mjs";

const SEVENS = "4ccccb72-d5db-4098-a7d4-1c28a0755e7b";
const DAIFUGO = "2eb37847-1b7e-43e4-ad98-901d5b830ac4";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}
const checkAdmin = async () => response({ isAdmin: true, userId: "admin-test" });

class MockDatabase {
  constructor() {
    this.queries = [];
    this.experiments = new Map();
  }
  prepare(query) {
    const statement = {
      query: String(query),
      values: [],
      database: this,
      bind(...values) { this.values = values; return this; },
      first: async function() {
        if (this.query.includes("FROM kuro_ai_lab_experiments WHERE id")) {
          const row = this.database.experiments.get(this.values[0]) || null;
          if (!row) return null;
          return this.query.includes("SELECT id,status") ? { id: row.id, status: row.status } : row;
        }
        return null;
      },
      all: async () => ({ results: [] }),
      run: async function() {
        this.database.queries.push({ query: this.query, values: [...this.values] });
        if (this.query.includes("INSERT INTO kuro_ai_lab_experiments")) {
          const [id, name, game_id, target_games, concurrency, agents_json, rules_json, created_by, created_at, updated_at, started_at] = this.values;
          this.database.experiments.set(id, {
            id, name, game_id, status: "running", target_games, concurrency,
            agents_json, rules_json, created_by, created_at, updated_at,
            started_at, completed_at: null
          });
        }
        return { meta: { changes: 1 } };
      }
    };
    return statement;
  }
  async batch(statements) {
    for (const statement of statements) await statement.run();
    return statements.map(() => ({ meta: { changes: 1 } }));
  }
}

test("AI Lab database adapter rewrites every game-state table to the private sandbox", () => {
  const queries = [];
  const db = {
    prepare(query) {
      queries.push(String(query));
      return { query: String(query), bind() { return this; } };
    },
    async batch(statements) { return statements; }
  };
  const lab = createKuroAiLabDatabase(db);
  lab.prepare(
    "SELECT r.id,p.display_name,s.session_state FROM game_online_rooms r " +
    "JOIN game_online_room_members m ON m.room_id=r.id JOIN profiles p ON p.id=m.user_id " +
    "LEFT JOIN game_sevens_private_sessions s ON s.room_id=r.id"
  );
  lab.prepare("CREATE TABLE IF NOT EXISTS game_daifugo_action_receipts (room_id TEXT)");
  lab.prepare("DELETE FROM kuro_d1_matchmaking_queue WHERE room_id=?");
  assert.match(queries[0], /kuro_ai_lab_rooms/);
  assert.match(queries[0], /kuro_ai_lab_room_members/);
  assert.match(queries[0], /kuro_ai_lab_profiles/);
  assert.match(queries[0], /kuro_ai_lab_sevens_sessions/);
  assert.match(queries[1], /kuro_ai_lab_daifugo_receipts/);
  assert.match(queries[2], /kuro_ai_lab_queue/);
  assert.equal(queries.some(query => /\b(game_online_rooms|profiles|kuro_d1_matchmaking_queue)\b/.test(query)), false);
});

test("AI Lab rejects unauthenticated administrators before reading or writing D1", async () => {
  let queried = false;
  const result = await handleKuroAiLab(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-lab", { headers: { Authorization: "Bearer test" } }),
    { KURO_GAME_ONLINE_DB: { prepare() { queried = true; throw new Error("must not query"); } } },
    { checkAdmin: async () => response({ isAdmin: false }, 403) }
  );
  assert.equal(result.status, 403);
  assert.equal(queried, false);
});

test("AI Lab validates supported game and agent count before creating a sandbox", async () => {
  const database = new MockDatabase();
  const unsupported = await handleKuroAiLab(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-lab", {
      method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: "unsupported-game", agents: [{}, {}], targetGames: 10 })
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  assert.equal(unsupported.status, 400);
  const oneAgent = await handleKuroAiLab(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-lab", {
      method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: SEVENS, agents: [{}], targetGames: 10 })
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  assert.equal(oneAgent.status, 400);
  assert.equal(database.queries.length, 0);
});

test("AI Lab creates isolated experiment and match records without touching production queues or rankings", async () => {
  const database = new MockDatabase();
  const result = await handleKuroAiLab(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-lab", {
      method: "POST",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        name: "Seven AI test",
        gameId: SEVENS,
        targetGames: 3,
        concurrency: 2,
        agents: [
          { name: "Alpha", difficulty: "hard" },
          { name: "Beta", difficulty: "expert" }
        ]
      })
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.ok(data.experimentId);
  assert.equal(data.experiment.targetGames, 3);
  assert.equal(data.experiment.status, "running");
  assert.deepEqual(data.experiment.agents.map(agent => agent.name), ["Alpha", "Beta"]);
  const matchWrites = database.queries.filter(entry => entry.query.includes("INSERT INTO kuro_ai_lab_matches"));
  assert.equal(matchWrites.length, 3);
  assert.equal(database.queries.some(entry =>
    /\b(game_online_rooms|game_online_room_members|kuro_d1_matchmaking_queue|game_rankings|kuro_coins)\b/.test(entry.query)
  ), false);
  assert.ok(database.queries.every(entry => entry.query.includes("kuro_ai_lab_")));
});

test("AI Lab supports only pause, resume and stop commands for an existing experiment", async () => {
  const database = new MockDatabase();
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  database.experiments.set(id, {
    id, name: "Paused experiment", game_id: DAIFUGO, status: "running",
    target_games: 1, concurrency: 1, agents_json: JSON.stringify([{name:"A"},{name:"B"}]),
    rules_json: "{}", created_by: "admin", created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  const result = await handleKuroAiLab(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-lab", {
      method: "POST",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pause", experimentId: id })
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  assert.equal(result.status, 200);
  assert.equal((await result.json()).ok, true);
  assert.ok(database.queries.some(entry => entry.query.includes("SET status='paused'")));
});

test("UNON AI Lab runs official and local matches entirely in its sandbox with versioned agents", () => {
  const agents = [
    { name: "Standard", difficulty: "hard", version: "baseline-v1" },
    { name: "Tempo", difficulty: "hard", version: "tempo-v2" },
    { name: "Control", difficulty: "hard", version: "control-v2" }
  ];
  for (const ruleMode of ["official", "local"]) {
    const match = simulateKuroAiLabUnonMatch({
      agents, ruleMode, matchIndex: 2, seed: "ai-lab-version-comparison", maxActions: 8000
    });
    assert.equal(match.game.phase, "finished");
    assert.ok(match.turns > 0 && match.turns <= 8000);
    assert.equal(match.result.gameId, "faa155cb-2143-4361-9a96-dc759d334e46");
    assert.equal(match.result.ruleMode, ruleMode);
    assert.equal(match.result.ranking.length, 3);
    assert.equal(match.result.ranking[0].placement, 1);
    assert.deepEqual(
      new Set(match.result.ranking.map(item => item.version)),
      new Set(["baseline-v1", "tempo-v2", "control-v2"])
    );
    assert.ok(match.result.ranking.every(item =>
      Number.isInteger(item.remainingCards) && Number.isFinite(item.remainingPoints)
    ));
  }
});

test("UNON AI Lab keeps deck, hands and simulation state server-side rather than adding a room", () => {
  const match = simulateKuroAiLabUnonMatch({
    agents: [{name:"A",version:"baseline-v1"},{name:"B",version:"tempo-v2"}],
    ruleMode: "official", matchIndex: 1, seed: "private-state-test"
  });
  const split = match.game;
  assert.ok(Array.isArray(split.deck));
  assert.ok(split.players.every(player => Array.isArray(player.hand)));
  assert.equal(match.result.ranking.some(item => item.agentId === "00000000-0000-4000-8000-000100000001"), true);
});

test("AI Lab deployment is wired into the Worker and its isolated migration", async () => {
  const { readFile } = await import("node:fs/promises");
  const worker = await readFile(new URL("../worker.js", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/20261201_kuro_ai_lab.sql", import.meta.url), "utf8");
  assert.match(worker, /handleKuroAiLab/);
  assert.match(worker, /reason: "emergency_kill_switch"/);
  assert.match(worker, /actionBody\?\.action \|\| ""\) === "tick"/);
  assert.match(worker, /AI LABは緊急停止中です/);
  assert.match(worker, /Emergency stop: creating\/resuming an experiment must not start background work/);
  assert.match(worker, /url\.pathname === "\/api\/kuro-d1\/ai-lab"/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS kuro_ai_lab_experiments/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS kuro_ai_lab_matches/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS kuro_ai_lab_rooms/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS kuro_ai_lab_daifugo_sessions/);
  const unonMigration = await readFile(new URL("../migrations/20261201_kuro_ai_lab_unon_versions.sql", import.meta.url), "utf8");
  assert.match(unonMigration, /faa155cb-2143-4361-9a96-dc759d334e46/);
  assert.match(unonMigration, /CREATE TABLE IF NOT EXISTS kuro_ai_lab_match_states/);
  const lab = await readFile(new URL("../kuro-ai/lab.mjs", import.meta.url), "utf8");
  assert.match(lab, /simulateKuroAiLabUnonMatch/);
  assert.match(lab, /runLabUnonMatchSlice/);
  assert.match(lab, /kuro_ai_lab_match_states/);
});
