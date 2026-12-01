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

test("test and permanent AI release profiles are read as independent saved settings", async () => {
  const database = {
    prepare(sql) {
      return {
        all: async () => {
          if (String(sql).includes("kuro_ai_release_profiles")) return { results: [
            { profile_type: "test", game_id: TEST_GAME, release_count: 3, difficulty: "easy", allow_ai_only: 0 },
            { profile_type: "permanent", game_id: DAIFUGO, release_count: 24, difficulty: "expert", allow_ai_only: 1 }
          ] };
          if (String(sql).includes("kuro_ai_permanent_pool_settings")) return { results: [
            { game_id: DAIFUGO, pool_enabled: 1, target_count: 24, difficulty: "expert", allow_ai_only: 1 }
          ] };
          if (String(sql).includes("kuro_ai_release_jobs")) return { results: [] };
          throw new Error("Unexpected query: " + sql);
        }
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
  assert.equal(data.profiles.length, 2);
  assert.deepEqual(data.profiles.map(item => item.profileType), ["test", "permanent"]);
  assert.equal(data.profiles[0].count, 3);
  assert.equal(data.profiles[0].difficulty, "easy");
  assert.equal(data.profiles[0].allowAiOnly, false);
  assert.equal(data.profiles[1].count, 24);
  assert.equal(data.profiles[1].difficulty, "expert");
  assert.equal(data.profiles[1].allowAiOnly, true);
});

test("saving one release profile writes only that profile type", async () => {
  const writes = [];
  const database = {
    prepare(sql) {
      const statement = { sql: String(sql), values: [] };
      return {
        bind(...values) { statement.values = values; return this; },
        run: async () => { writes.push({ sql: statement.sql, values: statement.values }); return { meta: { changes: 1 } }; }
      };
    },
    async batch(statements) { for (const statement of statements) await statement.run(); return statements.map(() => ({ meta: { changes: 1 } })); }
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
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /ON CONFLICT\(profile_type\) DO UPDATE/);
  assert.match(writes[1].sql, /kuro_ai_permanent_pool_settings/);
  assert.match(writes[1].sql, /ON CONFLICT\(game_id\) DO UPDATE/);
  assert.equal(writes[0].values[0], "permanent");
  assert.equal(writes[0].values[1], DAIFUGO);
  assert.equal(writes[0].values[2], 32);
  assert.equal(writes[0].values[3], "hard");
  assert.equal(writes[0].values[4], 1);
  assert.equal(writes[0].values[5], "2026-12-01T00:00:00.000Z");
  assert.equal(writes[1].values[0], DAIFUGO);
  assert.equal(writes[1].values[1], 1);
  assert.equal(writes[1].values[2], 32);
  assert.equal(data.profile.profileType, "permanent");
  assert.equal(data.profile.allowAiOnly, true);
  assert.equal(data.profile.poolEnabled, true);
});

test("release mode is explicitly derived from profile type, not a shared checkbox", async () => {
  const batches = [];
  const database = {
    prepare(sql) {
      const statement = {
        sql: String(sql), values: [],
        bind(...values) { this.values = values; return this; },
        first: async () => String(sql).includes("kuro_ai_runtime_settings") ? null : null,
        all: async () => ({ results: [] }),
        run: async () => ({ meta: { changes: 1 } })
      };
      return statement;
    },
    async batch(statements) {
      batches.push(statements.map(statement => ({ sql: statement.sql, values: statement.values })));
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const result = await handleKuroAiAdminRelease(
    adminRequest({
      action: "create", profileType: "permanent", gameId: TEST_GAME,
      count: 2, difficulty: "normal", allowAiOnly: false
    }),
    { KURO_GAME_ONLINE_DB: database, KURO_AI_ENABLED: "true" },
    { checkAdmin }
  );
  const data = await result.json();
  assert.equal(result.status, 200);
  assert.equal(data.testMode, false);
  assert.equal(data.profileType, "permanent");
  const jobWrite = batches.flat().find(item => item.sql.includes("INSERT INTO kuro_ai_release_jobs"));
  const botWrite = batches.flat().find(item => item.sql.includes("INSERT INTO kuro_ai_release_bots"));
  assert.ok(jobWrite);
  assert.ok(botWrite);
  assert.equal(jobWrite.values[4], 0);
  assert.equal(botWrite.values[4], 0);
});

test("legacy release calls retain their previous test-mode behavior", async () => {
  const release = await readFile(new URL("../kuro-ai/release.mjs", import.meta.url), "utf8");
  assert.match(release, /body\.testMode === false \? "permanent" : "test"/);
  assert.match(release, /const testMode = profileType === "test"/);
});

test("release profile migration seeds separate test and permanent defaults", async () => {
  const sql = await readFile(new URL("../migrations/20261201_kuro_ai_release_profiles.sql", import.meta.url), "utf8");
  const poolSql = await readFile(new URL("../migrations/20261201_kuro_ai_permanent_pool.sql", import.meta.url), "utf8");
  assert.match(sql, /profile_type TEXT PRIMARY KEY/);
  assert.match(sql, /'test'.*'permanent'/s);
  assert.match(sql, /INSERT OR IGNORE/);
  assert.match(poolSql, /CREATE TABLE IF NOT EXISTS kuro_ai_permanent_pool_settings/);
  assert.match(poolSql, /pool_enabled/);
  assert.match(poolSql, /target_count/);
});
