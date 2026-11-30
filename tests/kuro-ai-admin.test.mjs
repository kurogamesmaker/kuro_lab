import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { handleKuroAiAdminStatus, handleKuroAiAdminSettings } from "../kuro-ai/admin.mjs";
import { handleKuroAiAdminRelease } from "../kuro-ai/release.mjs";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

test("AI admin status requires an administrator before reading online D1", async () => {
  let queried = false;
  const result = await handleKuroAiAdminStatus(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", { headers: { Authorization: "Bearer test" } }),
    { KURO_GAME_ONLINE_DB: { prepare() { queried = true; throw new Error("must not query"); } } },
    { checkAdmin: async () => response({ isAdmin: false, error: "forbidden" }, 403) }
  );
  assert.equal(result.status, 403);
  assert.equal(queried, false);
});

test("AI admin status reports real server gates and aggregates AI room counts without exposing players", async () => {
  let sql = "";
  const onlineDb = {
    prepare(query) {
      sql = query;
      return {
        bind(...values) {
          if (query.includes("kuro_ai_runtime_settings")) return this;
          return {
            all: async () => ({ results: [
              { game_id: "4ccccb72-d5db-4098-a7d4-1c28a0755e7b", status: "waiting", room_count: 2 },
              { game_id: "2eb37847-1b7e-43e4-ad98-901d5b830ac4", status: "playing", room_count: 1 }
            ] })
          };
        },
        first: async () => null,
        all: async () => ({ results: [
          { game_id: "4ccccb72-d5db-4098-a7d4-1c28a0755e7b", status: "waiting", room_count: 2 },
          { game_id: "2eb37847-1b7e-43e4-ad98-901d5b830ac4", status: "playing", room_count: 1 }
        ] })
      };
    }
  };
  const result = await handleKuroAiAdminStatus(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", { headers: { Authorization: "Bearer test" } }),
    { KURO_GAME_ONLINE_DB: onlineDb, KURO_AI_ENABLED: "false" },
    {
      checkAdmin: async (_request, _env) => response({ isAdmin: true, userId: "admin-user" }),
      fetch: async () => response({ ok: true, service: "kuro-online-room", aiEnabled: true })
    }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.match(sql, /^SELECT /i);
  assert.match(sql, /kuro_ai_active_rooms/);
  assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE|DROP|CREATE/i);
  assert.equal(data.gates.d1.enabled, false);
  assert.equal(data.gates.unon.enabled, true);
  assert.equal(data.games.find(game => game.name === "七ならべ").activeRooms.waiting, 2);
  assert.equal(data.games.find(game => game.name === "大富豪").activeRooms.playing, 1);
  assert.equal(data.games.find(game => game.name === "UNON").roomStatsAvailable, true);
  assert.equal(data.games.find(game => game.name === "七ならべ").roomStatsAvailable, true);
  assert.equal(data.results.persisted, false);
  assert.equal(data.aiven.persistenceConnected, false);
  assert.equal(JSON.stringify(data).includes("admin-user"), false);
});

test("AI admin status marks the separate UNON worker unknown when health is unreachable", async () => {
  const onlineDb = { prepare: () => ({ first: async () => null, all: async () => ({ results: [] }) }) };
  const result = await handleKuroAiAdminStatus(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", { headers: { Authorization: "Bearer test" } }),
    { KURO_GAME_ONLINE_DB: onlineDb, KURO_AI_ENABLED: "true" },
    { checkAdmin: async () => response({ isAdmin: true }), fetch: async () => { throw new Error("offline"); } }
  );
  const data = await result.json();
  assert.equal(data.gates.d1.enabled, true);
  assert.equal(data.gates.unon.reachable, false);
  assert.equal(data.games.find(game => game.name === "UNON").enabled, false);
});

test("AI admin status endpoint only accepts GET", async () => {
  const result = await handleKuroAiAdminStatus(new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", { method: "POST" }), {});
  assert.equal(result.status, 405);
});

test("KURO Admin contains a dedicated AI management tab and refresh flow", async () => {
  const html = await readFile(new URL("../admin/index.html", import.meta.url), "utf8");
  assert.ok(html.includes('data-ops-tab="ai"'));
  assert.ok(html.includes('id="opsAiView"'));
  assert.ok(html.includes('id="opsAiSettingsPanel"'));
  assert.ok(html.includes('id="opsAiSettingsSave"'));
  assert.ok(html.includes("/api/kuro-d1/ai-admin-settings"));
  assert.ok(html.includes("/api/kuro-d1/ai-admin-status"));
  assert.ok(html.includes("opsAiRefresh"));
  assert.ok(html.includes('Authorization:"Bearer "+accessToken'));
});

test("AI admin status handles preview D1 without room tables without reporting false zeroes", async () => {
  const result = await handleKuroAiAdminStatus(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", { headers: { Authorization: "Bearer test" } }),
    {
      KURO_GAME_ONLINE_DB: { prepare: query => ({
        first: async () => null,
        all: async () => { if (query.includes("kuro_ai_active_rooms")) throw new Error("no such table"); return { results: [] }; }
      }) },
      KURO_AI_ENABLED: "false"
    },
    {
      checkAdmin: async () => response({ isAdmin: true }),
      fetch: async () => response({ ok: true, aiEnabled: false })
    }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.activeRoomStats.available, false);
  assert.equal(data.games[0].activeRooms.waiting, 0);
});

test("AI admin status permits only the configured Admin origins", async () => {
  const allowed = await handleKuroAiAdminStatus(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", {
      method: "OPTIONS", headers: { Origin: "https://admin.kurolab.cc.cd" }
    }), {}
  );
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://admin.kurolab.cc.cd");
  const rejected = await handleKuroAiAdminStatus(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-status", {
      method: "OPTIONS", headers: { Origin: "https://attacker.example" }
    }), {}
  );
  assert.equal(rejected.status, 403);
});

test("KURO Admin inline JavaScript parses successfully", async () => {
  const html = await readFile(new URL("../admin/index.html", import.meta.url), "utf8");
  const start = html.lastIndexOf("<script>");
  const end = start >= 0 ? html.indexOf("</script>", start) : -1;
  assert.ok(start >= 0 && end > start, "inline admin script should exist");
  try {
    new Script(html.slice(start + "<script>".length, end), { filename: "admin/index.html:inline-script" });
  } catch (error) {
    error.message += " [inline script parser details: " + (error.stack || error.message) + "]";
    throw error;
  }
});


test("AI settings endpoint only permits GET and PUT after admin validation", async () => {
  let checked = false;
  const denied = await handleKuroAiAdminSettings(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-settings", { method: "PUT", headers: { Authorization: "Bearer test" }, body: JSON.stringify({ settings: { enabled: true } }) }),
    { KURO_GAME_ONLINE_DB: {} },
    { checkAdmin: async () => { checked = true; return response({ isAdmin: false }, 403); } }
  );
  assert.equal(denied.status, 403);
  assert.equal(checked, true);
});

test("AI release rejects non-admin requests before reading or writing the queue", async () => {
  let queried = false;
  const result = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
      method: "POST",
      headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: "2eb37847-1b7e-43e4-ad98-901d5b830ac4", count: 10 })
    }),
    { KURO_GAME_ONLINE_DB: { prepare() { queried = true; throw new Error("must not query"); } } },
    { checkAdmin: async () => response({ isAdmin: false }, 403) }
  );
  assert.equal(result.status, 403);
  assert.equal(queried, false);
});

test("AI release validates game IDs and caps total release size", async () => {
  const database = { prepare: () => ({ first: async () => null, all: async () => ({ results: [] }) }) };
  const checkAdmin = async () => response({ isAdmin: true, userId: "admin-test" });
  const unsupported = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
      method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: "faa155cb-2143-4361-9a96-dc759d334e46", count: 10 })
    }),
    { KURO_GAME_ONLINE_DB: database, KURO_AI_ENABLED: "true" },
    { checkAdmin }
  );
  assert.equal(unsupported.status, 400);
  const excessive = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
      method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: "2eb37847-1b7e-43e4-ad98-901d5b830ac4", count: 1001 })
    }),
    { KURO_GAME_ONLINE_DB: database, KURO_AI_ENABLED: "true" },
    { checkAdmin }
  );
  assert.equal(excessive.status, 400);
});

test("AI release inserts bots into the existing D1 matchmaking queue and supports three Daifugo AI seats", async () => {
  const statements = [];
  const makeStatement = query => ({
    query,
    values: [],
    bind(...values) { this.values = values; return this; },
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => ({ meta: { changes: 1 } })
  });
  const database = {
    prepare(query) { const statement = makeStatement(query); statements.push(statement); return statement; },
    async batch(batch) { statements.push(...batch); return batch.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
      method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", gameId: "2eb37847-1b7e-43e4-ad98-901d5b830ac4", count: 3, difficulty: "hard", testMode: true })
    }),
    { KURO_GAME_ONLINE_DB: database, KURO_AI_ENABLED: "true" },
    { checkAdmin: async () => response({ isAdmin: true, userId: "admin-test" }) }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.count, 3);
  assert.equal(data.maxAiPerRoom, 3);
  const queueWrites = statements.filter(item => String(item.query).includes("INSERT INTO kuro_d1_matchmaking_queue"));
  const botWrites = statements.filter(item => String(item.query).includes("INSERT INTO kuro_ai_release_bots"));
  assert.equal(new Set(queueWrites).size, 3);
  assert.equal(new Set(botWrites).size, 3);
  assert.ok(queueWrites.every(item => String(item.query).includes("'official'")));
  assert.ok(queueWrites.every(item => item.values.length === 4));
});

test("KURO Admin displays four-player Daifugo AI capacity and AI release controls", async () => {
  const html = await readFile(new URL("../admin/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("大富豪（最大3体/試合）"));
  assert.ok(html.includes('id="opsAiReleasePanel"'));
  assert.ok(html.includes('id="opsAiReleaseCount"'));
  assert.ok(html.includes('data-ai-game-max-per-room='));
  assert.ok(html.includes("/api/kuro-d1/ai-admin-release"));
});
