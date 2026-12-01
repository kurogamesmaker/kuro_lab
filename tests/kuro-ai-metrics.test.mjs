import test from "node:test";
import assert from "node:assert/strict";
import {
  recordKuroAiRuntimeMetric,
  isKuroAiCircuitOpen,
  KURO_AI_CIRCUIT_ERROR_LIMIT,
  KURO_AI_CIRCUIT_COOLDOWN_MS,
} from "../kuro-ai/metrics.mjs";

const SEVENS = "4ccccb72-d5db-4098-a7d4-1c28a0755e7b";

test("runtime metrics accept only supported game IDs and avoid recording skipped turns", async () => {
  let prepared = 0;
  const database = { prepare() { prepared++; throw new Error("should not query"); } };
  assert.equal(await recordKuroAiRuntimeMetric(database, "unknown-game", { status: "ok" }), false);
  assert.equal(await recordKuroAiRuntimeMetric(database, SEVENS, { status: "skipped" }), false);
  assert.equal(prepared, 0);
});

test("runtime metrics store sanitized aggregate counters without room or user payloads", async () => {
  const statements = [];
  const database = {
    prepare(sql) {
      const item = { query: String(sql), values: [] };
      statements.push(item);
      return {
        bind(...params) { item.values = params; return this; },
        run: async () => ({ meta: { changes: 1 } }),
      };
    },
  };
  const now = Date.parse("2026-12-01T10:00:00.000Z");
  const ok = await recordKuroAiRuntimeMetric(database, SEVENS, {
    status: "error",
    errorCode: "AI_ACTION_REJECTED <user-id>",
    actionCount: 3,
    durationMs: 245,
    now,
  });
  assert.equal(ok, true);
  assert.match(statements[0].query, /ON CONFLICT\(game_id\) DO UPDATE/);
  assert.match(statements[0].query, /consecutive_errors\+1>=3/);
  assert.match(statements[1].query, /kuro_ai_runtime_minute_rollups/);
  assert.match(statements[2].query, /kuro_ai_runtime_events/);
  const values = statements[0].values;
  assert.equal(values[0], SEVENS);
  assert.equal(values[1], 0);
  assert.equal(values[2], 1);
  assert.equal(values[3], 3);
  assert.equal(values[4], 1);
  assert.equal(values[5], "error");
  assert.equal(values[6], "AI_ACTION_REJECTED__user-id_");
  assert.equal(values[9], 245);
  assert.equal(Date.parse(values[11]), now + KURO_AI_CIRCUIT_COOLDOWN_MS);
  assert.equal(statements[2].values[1], SEVENS);
  assert.equal(statements[2].values[2], "ai_run_error");
  assert.equal(KURO_AI_CIRCUIT_ERROR_LIMIT, 3);
});

test("circuit breaker opens only after three errors and automatically expires", async () => {
  const now = Date.parse("2026-12-01T10:00:00.000Z");
  let row = { consecutive_errors: 2, circuit_open_until: null };
  const database = {
    prepare() { return { bind() { return this; }, first: async () => row }; },
  };
  assert.equal(await isKuroAiCircuitOpen(database, SEVENS, now), false);
  row = {
    consecutive_errors: 3,
    circuit_open_until: new Date(now + KURO_AI_CIRCUIT_COOLDOWN_MS).toISOString(),
  };
  assert.equal(await isKuroAiCircuitOpen(database, SEVENS, now), true);
  assert.equal(await isKuroAiCircuitOpen(database, SEVENS, now + KURO_AI_CIRCUIT_COOLDOWN_MS + 1), false);
});

test("circuit breaker fails open when monitoring storage is unavailable", async () => {
  const database = { prepare() { throw new Error("D1 unavailable"); } };
  assert.equal(await isKuroAiCircuitOpen(database, SEVENS), false);
});
