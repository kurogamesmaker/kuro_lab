import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import {
  defaultKuroAiSettings,
  normalizeKuroAiSettings,
  getKuroAiGameSettings,
} from "../kuro-ai/runtime-config.mjs";
import { handleKuroAiAdminSettings, handleKuroAiMatchmakingConfig } from "../kuro-ai/admin.mjs";
import { handleKuroAiLab } from "../kuro-ai/lab.mjs";
import { handleKuroAiAdminRelease } from "../kuro-ai/release.mjs";

const UNON = "faa155cb-2143-4361-9a96-dc759d334e46";
const SEVENS = "4ccccb72-d5db-4098-a7d4-1c28a0755e7b";
const DAIFUGO = "2eb37847-1b7e-43e4-ad98-901d5b830ac4";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("AI Control Center defaults to 30 seconds and validates global and per-game controls", () => {
  const defaults = defaultKuroAiSettings(true);
  assert.equal(defaults.humanWaitSeconds, 30);
  assert.equal(defaults.emergencyStop, false);
  assert.equal(defaults.adaptiveMatchmaking, false);
  assert.equal(defaults.autoThrottleEnabled, true);

  const settings = normalizeKuroAiSettings({
    enabled: true,
    emergencyStop: true,
    humanWaitSeconds: 0,
    adaptiveMatchmaking: true,
    adaptiveMinWaitSeconds: 15,
    adaptiveMaxWaitSeconds: 999,
    autoThrottleEnabled: false,
    maxAutonomousAdvancesPerTick: 99,
    games: [
      { gameId: SEVENS, enabled: true, humanWaitSeconds: 42, difficulty: "hard" },
      { gameId: DAIFUGO, enabled: true, humanWaitSeconds: null },
    ],
  }, defaults);
  assert.equal(settings.humanWaitSeconds, 0);
  assert.equal(settings.adaptiveMinWaitSeconds, 15);
  assert.equal(settings.adaptiveMaxWaitSeconds, 180);
  assert.equal(settings.maxAutonomousAdvancesPerTick, 12);
  assert.equal(settings.autoThrottleEnabled, false);
  assert.equal(getKuroAiGameSettings(settings, SEVENS).humanWaitSeconds, 42);
  assert.equal(getKuroAiGameSettings(settings, DAIFUGO).humanWaitSeconds, 0);
  assert.equal(getKuroAiGameSettings(settings, UNON).enabled, false);
  assert.equal(getKuroAiGameSettings(settings, SEVENS).enabled, false);
  assert.equal(settings.emergencyStop, true);
});

test("test-mode AI release creation is blocked unless the explicit test gate is enabled", async () => {
  const database = {
    prepare(query) {
      return {
        bind() { return this; },
        first: async () => String(query).includes("kuro_ai_runtime_settings")
          ? { settings_json: JSON.stringify(defaultKuroAiSettings(true)) }
          : null,
      };
    },
    async batch() { throw new Error("must not create a test release while the gate is off"); },
  };
  const result = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
      method: "POST",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: SEVENS, count: 4, profileType: "test" }),
    }),
    { KURO_GAME_ONLINE_DB: database, KURO_AI_ENABLED: "true" },
    { checkAdmin: async () => response({ isAdmin: true, userId: "admin-test" }) },
  );
  const data = await result.json();
  assert.equal(result.status, 409);
  assert.equal(data.code, "test_release_disabled");
});

test("AI LAB auto-run defaults off and disabling it pauses active experiments and queued matches", async () => {
  const existing = { ...defaultKuroAiSettings(true), labAutoRunEnabled: true };
  const batches = [];
  const database = {
    prepare(query) {
      const statement = {
        query: String(query),
        values: [],
        bind(...values) { this.values = values; return this; },
        first: async () => String(query).includes("kuro_ai_runtime_settings")
          ? { settings_json: JSON.stringify(existing) }
          : null,
      };
      return statement;
    },
    async batch(statements) {
      batches.push(...statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    },
  };
  const result = await handleKuroAiAdminSettings(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-settings", {
      method: "PUT",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ settings: { ...existing, labAutoRunEnabled: false } }),
    }),
    { KURO_GAME_ONLINE_DB: database, KURO_AI_ENABLED: "true" },
    { checkAdmin: async () => response({ isAdmin: true, userId: "admin-test" }) },
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.settings.labAutoRunEnabled, false);
  const sql = batches.map(statement => statement.query);
  assert.ok(sql.some(query => query.includes("UPDATE kuro_ai_lab_experiments SET status='paused'")));
  assert.ok(sql.some(query => query.includes("UPDATE kuro_ai_lab_matches SET status='paused'")));
});

test("AI LAB manual tick endpoint remains available when scheduled auto-run is off", async () => {
  const database = {
    prepare(query) {
      return {
        query: String(query),
        bind() { return this; },
        all: async () => ({ results: [] }),
      };
    },
    async batch() { return []; },
  };
  const result = await handleKuroAiLab(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-lab", {
      method: "POST",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "tick", maxMatches: 1 }),
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin: async () => response({ isAdmin: true, userId: "admin-test" }) },
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.manual, true);
  assert.equal(data.summary.processed, 0);
});

test("public matchmaking config returns only a game-specific wait and safe AI settings", async () => {
  const saved = {
    enabled: true,
    humanWaitSeconds: 30,
    adaptiveMatchmaking: false,
    games: [{ gameId: UNON, enabled: true, humanWaitSeconds: 12, difficulty: "hard", maxAiPerRoom: 1 }],
  };
  const database = {
    prepare(query) {
      return {
        bind() { return this; },
        first: async () => String(query).includes("kuro_ai_runtime_settings")
          ? { settings_json: JSON.stringify(saved) }
          : { waiting_count: 0 },
      };
    },
  };
  const result = await handleKuroAiMatchmakingConfig(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-matchmaking-config?gameId=" + UNON, {
      headers: { Origin: "https://kurolab.cc.cd" },
    }),
    { KURO_GAME_ONLINE_DB: database }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.humanWaitSeconds, 12);
  assert.equal(data.difficulty, "hard");
  assert.equal(data.enabled, true);
  assert.equal("settings" in data, false);
});

test("public matchmaking config allows the sandboxed opaque iframe origin without credentials", async () => {
  const saved = {
    enabled: true,
    humanWaitSeconds: 30,
    games: [{ gameId: UNON, enabled: true, humanWaitSeconds: 9, difficulty: "normal" }],
  };
  const database = {
    prepare(query) {
      return {
        bind() { return this; },
        first: async () => String(query).includes("kuro_ai_runtime_settings")
          ? { settings_json: JSON.stringify(saved) }
          : { waiting_count: 0 },
      };
    },
  };
  const result = await handleKuroAiMatchmakingConfig(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-matchmaking-config?gameId=" + UNON, {
      headers: { Origin: "null" },
    }),
    { KURO_GAME_ONLINE_DB: database }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"), "null");
  assert.equal(result.headers.get("Vary"), "Origin");
  assert.equal(data.humanWaitSeconds, 9);

  const preflight = await handleKuroAiMatchmakingConfig(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-matchmaking-config?gameId=" + UNON, {
      method: "OPTIONS",
      headers: { Origin: "null" },
    }),
    { KURO_GAME_ONLINE_DB: database }
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "null");
  assert.match(preflight.headers.get("Access-Control-Allow-Methods"), /GET/);
});

test("public matchmaking config rejects unrelated cross-origin callers", async () => {
  const result = await handleKuroAiMatchmakingConfig(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-matchmaking-config?gameId=" + UNON, {
      headers: { Origin: "https://untrusted.example" },
    }),
    {}
  );
  assert.equal(result.status, 403);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"), null);
});

test("explicit per-game human wait overrides the global adaptive wait", async () => {
  const saved = {
    enabled: true,
    humanWaitSeconds: 30,
    adaptiveMatchmaking: true,
    adaptiveMinWaitSeconds: 5,
    adaptiveMaxWaitSeconds: 90,
    games: [{ gameId: SEVENS, enabled: true, difficulty: "normal", humanWaitSeconds: 42, maxAiPerRoom: 4 }],
  };
  const database = {
    prepare(query) {
      return {
        bind() { return this; },
        first: async () => String(query).includes("kuro_ai_runtime_settings")
          ? { settings_json: JSON.stringify(saved) }
          : { waiting_count: 1 },
      };
    },
  };
  const result = await handleKuroAiMatchmakingConfig(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-matchmaking-config?gameId=" + SEVENS),
    { KURO_GAME_ONLINE_DB: database }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.adaptiveMatchmaking, true);
  assert.equal(data.humanWaitSeconds, 42);
});

test("adaptive matchmaking chooses a bounded wait from the live human queue count", async () => {
  const saved = {
    enabled: true,
    humanWaitSeconds: 30,
    adaptiveMatchmaking: true,
    adaptiveMinWaitSeconds: 5,
    adaptiveMaxWaitSeconds: 90,
    games: [{ gameId: SEVENS, enabled: true, difficulty: "normal", maxAiPerRoom: 4 }],
  };
  const database = {
    prepare(query) {
      return {
        bind() { return this; },
        first: async () => String(query).includes("kuro_ai_runtime_settings")
          ? { settings_json: JSON.stringify(saved) }
          : { waiting_count: 4 },
      };
    },
  };
  const result = await handleKuroAiMatchmakingConfig(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-matchmaking-config?gameId=" + SEVENS),
    { KURO_GAME_ONLINE_DB: database }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.adaptiveMatchmaking, true);
  assert.equal(data.waitingPlayers, 4);
  assert.equal(data.humanWaitSeconds, 90);
});

test("clear completed AI monitor matches deletes only terminal rooms and retains active rooms", async () => {
  const deletedStatements = [];
  const liveRoomId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const finishedRoomId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const database = {
    prepare(query) {
      const sql = String(query);
      const statement = {
        query: sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        all: async () => sql.includes("SELECT DISTINCT r.id")
          ? { results: [
              {
                id: finishedRoomId,
                game_id: SEVENS,
                status: "finished",
                expires_at: new Date(Date.now() + 60_000).toISOString(),
                bot_status: "completed",
              },
              {
                id: liveRoomId,
                game_id: DAIFUGO,
                status: "playing",
                expires_at: new Date(Date.now() + 60_000).toISOString(),
                bot_status: "playing",
              },
            ] }
          : { results: [] },
        first: async () => sql.includes("SELECT session_state")
          ? { session_state: JSON.stringify({ public: { phase: "playing" } }) }
          : null,
        run: async () => ({ meta: { changes: 1 } }),
      };
      return statement;
    },
    async batch(statements) {
      deletedStatements.push(...statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    },
  };
  const result = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
      method: "POST",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_completed_matches" }),
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin: async () => response({ isAdmin: true, userId: "admin-test" }) }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.deleted, 1);
  const roomDeletes = deletedStatements.filter(statement =>
    String(statement.query).includes("DELETE FROM game_online_rooms")
  );
  assert.equal(roomDeletes.length, 1);
  assert.deepEqual(roomDeletes[0].values, [finishedRoomId, SEVENS]);
  assert.equal(deletedStatements.some(statement =>
    /DELETE FROM .*rank|DELETE FROM .*result/i.test(String(statement.query))
  ), false);
});

test("AI settings UI includes controls, monitor cleanup, and valid inline JavaScript", async () => {
  const html = await readFile(new URL("../admin/index.html", import.meta.url), "utf8");
  for (const id of [
    "opsAiEmergencyStop",
    "opsAiTestReleaseEnabled",
    "opsAiLabAutoRunEnabled",
    "opsAiLabAutoRunSave",
    "opsAiLabRunOnce",
    "opsAiHumanWaitSeconds",
    "opsAiAdaptiveMatchmaking",
    "opsAiAdaptiveMinWait",
    "opsAiAdaptiveMaxWait",
    "opsAiAutoThrottle",
    "opsAiMaxAdvances",
    "opsAiAuditRows",
    "opsAiMetricsBody",
    "opsAiMetricsStatus",
    "opsAiMatchesClearCompleted",
  ]) assert.ok(html.includes('id="' + id + '"'), "missing " + id);

  assert.match(html, /data-ai-game-wait=/);
  assert.match(html, /clear_completed_matches/);
  assert.match(html, /labAutoRunEnabled/);
  assert.doesNotMatch(html, /action:"tick"/);
  assert.doesNotMatch(html, /fetch\(["']\/api\/kuro-d1\/ai-lab/);
  assert.match(html, /Hard stop: no list\/status\/result fetches from the AI LAB page/);
  assert.match(html, /AI LABは完全停止中です/);
  assert.match(html, /control\.disabled=true/);
  assert.doesNotMatch(html, /else if\(opsAiTab==="lab"\).*loadOpsAiLab/);
  assert.match(html, /ランキング・正式な戦績は削除されません/);
  const start = html.lastIndexOf("<script>");
  const end = start >= 0 ? html.indexOf("</script>", start) : -1;
  assert.ok(start >= 0 && end > start);
  new Script(html.slice(start + "<script>".length, end), { filename: "admin/index.html:inline-script" });
});

test("UNON, Seven's, and Daifugo clients load their adjustable wait settings from the Worker API", async () => {
  const sdk = await readFile(new URL("../game-studio/kurog-online.js", import.meta.url), "utf8");
  const sevens = await readFile(new URL("../game-source/published/kuro-game-mwslp23x--4ccccb72-d5db-4098-a7d4-1c28a0755e7b/shared.js", import.meta.url), "utf8");
  const unon = await readFile(new URL("../game-source/published/kuro-game-mwr4r29p--faa155cb-2143-4361-9a96-dc759d334e46/extra.js", import.meta.url), "utf8");
  assert.match(sdk, /const KURO_AI_AUTO_MATCH_WAIT_MS = 30000/);
  assert.match(sdk, /ai-matchmaking-config\?gameId=/);
  assert.match(sdk, /Date\.now\(\) - state\.startedAt < state\.waitMs/);
  assert.match(sdk, /difficulty: state\.difficulty/);
  assert.match(sevens, /var SEVENS_AI_MATCH_WAIT_MS=30000/);
  assert.match(sevens, /async function sevensTryAiFallback/);
  assert.match(sevens, /sevensRequestAiOpponent/);

  assert.match(unon, /await conn\.addAiOpponent\(\{difficulty:"normal"\}\)/);
  new Script(sdk, { filename: "game-studio/kurog-online.js" });
  new Script(sevens, { filename: "sevens/shared.js" });
  new Script(unon, { filename: "unon/extra.js" });
});
