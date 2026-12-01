import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { handleKuroAiAdminRelease } from "../kuro-ai/release.mjs";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
const TEST_GAME = "4ccccb72-d5db-4098-a7d4-1c28a0755e7b";
const DAIFUGO = "2eb37847-1b7e-43e4-ad98-901d5b830ac4";
const checkAdmin = async () => response({ isAdmin: true, userId: "admin-test" });
function adminRequest(body) {
  return new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", {
    method: "POST",
    headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("test AI profile and permanent pool are read from separate configuration stores", async () => {
  const database = {
    prepare(sql) {
      return {
        first: async () => {
          if (String(sql).includes("kuro_ai_release_profiles")) return {
            profile_type: "test", game_id: TEST_GAME, release_count: 3,
            difficulty: "easy", allow_ai_only: 0, updated_at: null
          };
          if (String(sql).includes("kuro_ai_permanent_pool_settings")) return {
            game_id: DAIFUGO, pool_enabled: 1, target_count: 24,
            difficulty: "expert", allow_ai_only: 1, updated_at: null
          };
          return null;
        },
        all: async () => ({ results: [] })
      };
    }
  };
  const result = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", { headers: { Authorization: "Bearer test" } }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.deepEqual(data.profiles.map(item => item.profileType), ["test", "permanent"]);
  assert.equal(data.profiles[0].count, 3);
  assert.equal(data.profiles[0].difficulty, "easy");
  assert.equal(data.profiles[0].allowAiOnly, false);
  assert.equal(data.profiles[1].count, 24);
  assert.equal(data.profiles[1].difficulty, "expert");
  assert.equal(data.profiles[1].allowAiOnly, true);
  assert.equal(data.profiles[1].poolEnabled, true);
  assert.deepEqual(data.pools, []);
});

test("saving permanent AI writes only the per-game pool settings table", async () => {
  const writes = [];
  const database = {
    prepare(sql) {
      const statement = { sql: String(sql), values: [] };
      return {
        bind(...values) { statement.values = values; return this; },
        run: async () => { writes.push({ sql: statement.sql, values: statement.values }); return { meta: { changes: 1 } }; }
      };
    }
  };
  const result = await handleKuroAiAdminRelease(
    adminRequest({
      action: "save_profile", profileType: "permanent", gameId: DAIFUGO,
      count: 32, difficulty: "hard", allowAiOnly: true, poolEnabled: true
    }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /kuro_ai_permanent_pool_settings/);
  assert.match(writes[0].sql, /ON CONFLICT\(game_id\) DO UPDATE/);
  assert.deepEqual(writes[0].values.slice(0, 5), [DAIFUGO, 1, 32, "hard", 1]);
  assert.equal(data.profile.profileType, "permanent");
  assert.equal(data.profile.allowAiOnly, true);
  assert.equal(data.profile.poolEnabled, true);
});

test("permanent AI cannot be created as a one-off release job", async () => {
  let queried = false;
  const result = await handleKuroAiAdminRelease(
    adminRequest({
      action: "create", profileType: "permanent", gameId: TEST_GAME,
      count: 2, difficulty: "normal", allowAiOnly: false
    }),
    { KURO_GAME_ONLINE_DB: { prepare() { queried = true; throw new Error("should not query"); } } },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 409);
  assert.match(data.error, /常備AIは手動放出できません/);
  assert.equal(queried, false);
});

test("permanent AI jobs cannot be paused or stopped one-by-one", async () => {
  const database = {
    prepare(sql) {
      return {
        bind() { return this; },
        first: async () => String(sql).includes("SELECT id,status,test_mode")
          ? { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "active", test_mode: 0, created_by: "permanent-pool" }
          : null
      };
    }
  };
  const result = await handleKuroAiAdminRelease(
    adminRequest({ action: "pause", jobId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 409);
  assert.match(data.error, /常備AIはプール設定から一括管理/);
});

test("legacy release calls still default to test mode", async () => {
  const release = await readFile(new URL("../kuro-ai/release.mjs", import.meta.url), "utf8");
  assert.match(release, /body\.testMode === false \? "permanent" : "test"/);
  assert.match(release, /const testMode = profileType === "test"/);
});

test("release profile migration seeds test defaults and the pool migration has per-game target settings", async () => {
  const sql = await readFile(new URL("../migrations/20261201_kuro_ai_release_profiles.sql", import.meta.url), "utf8");
  const poolSql = await readFile(new URL("../migrations/20261201_kuro_ai_permanent_pool.sql", import.meta.url), "utf8");
  assert.match(sql, /profile_type TEXT PRIMARY KEY/);
  assert.match(sql, /'test'.*'permanent'/s);
  assert.match(sql, /INSERT OR IGNORE/);
  assert.match(poolSql, /CREATE TABLE IF NOT EXISTS kuro_ai_permanent_pool_settings/);
  assert.match(poolSql, /pool_enabled/);
  assert.match(poolSql, /target_count/);
});

test("AI release status returns per-game pool target and actual waiting, matched and playing totals", async () => {
  const database = {
    prepare(sql) {
      return {
        first: async () => null,
        all: async () => String(sql).includes("FROM kuro_ai_permanent_pool_settings s")
          ? { results: [{
              game_id: TEST_GAME, pool_enabled: 1, target_count: 20,
              difficulty: "hard", allow_ai_only: 0,
              waiting_count: 8, matched_count: 3, playing_count: 5,
              updated_at: "2026-12-01T00:00:00.000Z", updated_by: "admin"
            }] }
          : { results: [] }
      };
    }
  };
  const result = await handleKuroAiAdminRelease(
    new Request("https://kurolab.cc.cd/api/kuro-d1/ai-admin-release", { headers: { Authorization: "Bearer test" } }),
    { KURO_GAME_ONLINE_DB: database },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.pools.length, 1);
  assert.equal(data.pools[0].gameId, TEST_GAME);
  assert.equal(data.pools[0].targetCount, 20);
  assert.equal(data.pools[0].counts.total, 16);
  assert.equal(data.pools[0].counts.waiting, 8);
  assert.equal(data.pools[0].counts.matched, 3);
  assert.equal(data.pools[0].counts.playing, 5);
});
