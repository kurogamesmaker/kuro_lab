import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseSide,
  buyQuantity,
  handleKuroMarketScheduledBots,
  getKuroMarketRandomBotSchedule
} from "../market-bots-d1.js";

function makeBatchDb({ enabled = 1 } = {}) {
  const now = 1797070000000;
  const state = {
    cos: [{
      s: "KRTC", n: "KURO TECH", sec: "Technology",
      p: 110, o: 100, sh: 1000000, h: 110, l: 100, vol: 0
    }],
    fx: [], news: [], newsArticles: [], notice: null, halt: false,
    peg: { c: "USD", n: 1 }, corp: {}, priceHistory: {}
  };
  const shared = {
    id: 1, state_json: JSON.stringify(state), version: 1,
    config_version: 1, last_tick_ms: now, updated_at: new Date(now).toISOString()
  };
  const runtime = {
    cursor_bot_id: "", last_run_at: null, last_batch_id: null, version: 1
  };
  const investors = [{
    bot_id: "kuro-bot-momentum-00016",
    name: "投資家 00016",
    strategy: "momentum",
    cash: 20000,
    holdings_json: "{}",
    trade_count: 0,
    version: 1
  }, {
    bot_id: "kuro-bot-value-00017",
    name: "投資家 00017",
    strategy: "value",
    cash: 20000,
    holdings_json: "{}",
    trade_count: 0,
    version: 1
  }];
  const savedBatches = new Map();
  const trades = [];
  const triggerState = { market_signature: "", last_event_run_at_ms: 0, version: 1 };
  const calls = { batches: 0, statements: 0 };
  const settings = { enabled };

  const db = {
    calls,
    prepare(sql) {
      const make = values => ({
        sql,
        values,
        bind(...nextValues) { return make(nextValues); },
        async first() {
          if (/FROM market_bot_settings/.test(sql)) {
            return { enabled: settings.enabled, max_trades_per_tick: 6, cooldown_seconds: 120 };
          }
          if (/FROM market_shared_state/.test(sql)) return shared;
          if (/FROM market_bot_runtime/.test(sql)) return runtime;
          if (/FROM market_bot_trigger_state/.test(sql)) return triggerState;
          if (/FROM market_bot_batches WHERE batch_id/.test(sql)) {
            return savedBatches.has(values[0]) ? { batch_id: values[0] } : null;
          }
          if (/FROM market_user_accounts/.test(sql)) return { total: 0 };
          if (/FROM market_bot_accounts/.test(sql) && /AS total/.test(sql)) return { total: 0 };
          return null;
        },
        async all() {
          if (/FROM market_bot_accounts WHERE enabled=1/.test(sql)) return { results: investors };
          return { results: [] };
        },
        async run() { return { meta: { changes: 1 } }; }
      });
      return make([]);
    },
    async batch(statements) {
      calls.batches += 1;
      calls.statements += statements.length;
      const hasStopGuard = statements.some(statement =>
        /UPDATE market_bot_runtime SET cursor_bot_id/.test(statement.sql || "") &&
        String(statement.sql || "").includes("EXISTS(SELECT 1 FROM market_bot_settings WHERE id=1 AND enabled=1)")
      );
      if (hasStopGuard && Number(settings.enabled) !== 1) {
        throw new Error("market_tx_guard CHECK constraint failed");
      }
      for (const statement of statements) {
        const sql = statement.sql || "";
        const values = statement.values || [];
        if (/INSERT INTO market_bot_batches/.test(sql)) {
          if (savedBatches.has(values[0])) throw new Error("UNIQUE constraint failed: market_bot_batches.batch_id");
          savedBatches.set(values[0], { batch_id: values[0] });
        } else if (/UPDATE market_bot_runtime SET cursor_bot_id/.test(sql)) {
          runtime.cursor_bot_id = values[0];
          runtime.last_run_at = values[1];
          runtime.last_batch_id = values[2];
          runtime.version += 1;
        } else if (/UPDATE market_bot_trigger_state SET/.test(sql)) {
          triggerState.market_signature = values[0];
          triggerState.last_event_run_at_ms = values[1];
          triggerState.version += 1;
        } else if (/UPDATE market_shared_state SET state_json=/.test(sql)) {
          shared.state_json = values[0];
          shared.version += 1;
        } else if (/INSERT INTO market_bot_trades/.test(sql)) {
          trades.push({ botId: values[1], symbol: values[2], side: values[3], quantity: values[4] });
        }
      }
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  return { db, shared, runtime, triggerState, settings, savedBatches, trades, calls, now };
}

test("rule-based investor profiles choose trades without an AI call", () => {
  const company = { s: "KRTC", p: 110, o: 100, sh: 1000000 };
  const state = { newsArticles: [] };
  const account = { cash: 20000, hold: {}, hist: [] };
  assert.equal(chooseSide({ strategy: "momentum" }, company, state, account), "buy");
  assert.equal(chooseSide({ strategy: "contrarian" }, company, state, account), null);
  assert.equal(buyQuantity(company, 110, 20000, 0), 5);
});

test("scheduled BOT engine evaluates investors in one D1 batch and is idempotent per minute", async () => {
  const fixture = makeBatchDb();
  const first = await handleKuroMarketScheduledBots(
    { KURO_BACKEND_DB: fixture.db },
    { scheduledTime: fixture.now }
  );
  assert.equal(first.evaluated, 2);
  assert.equal(first.executed, 1);
  assert.equal(fixture.calls.batches, 1);
  assert.equal(fixture.trades.length, 1);
  assert.equal(fixture.runtime.cursor_bot_id, "kuro-bot-value-00017");

  const retry = await handleKuroMarketScheduledBots(
    { KURO_BACKEND_DB: fixture.db },
    { scheduledTime: fixture.now }
  );
  assert.equal(retry.reason, "duplicate_batch");
  assert.equal(fixture.calls.batches, 1);
  assert.equal(fixture.trades.length, 1);
});


test("daily random BOT schedule creates two or three separated non-five-minute JST slots", () => {
  const scheduledAt = Date.UTC(2026, 11, 12, 0, 0, 0) - 9 * 60 * 60 * 1000;
  const first = getKuroMarketRandomBotSchedule(scheduledAt);
  const second = getKuroMarketRandomBotSchedule(scheduledAt + 12 * 60 * 60 * 1000);
  assert.equal(first.dayKey, "2026-12-12");
  assert.equal(first.count, first.slots.length);
  assert.ok(first.count === 2 || first.count === 3);
  assert.deepEqual(first.slots, second.slots);
  assert.ok(first.slots.every(minute => minute % 5 !== 0));
  for (let i = 0; i < first.slots.length; i++) {
    for (let j = i + 1; j < first.slots.length; j++) {
      const distance = Math.abs(first.slots[i] - first.slots[j]);
      assert.ok(Math.min(distance, 1440 - distance) >= 180);
    }
  }
});

test("a significant market move creates one extra BOT batch and is then deduplicated", async () => {
  const fixture = makeBatchDb();
  const options = { scheduledTime: fixture.now, triggerType: "scheduled", enableExtraTriggers: true };
  const first = await handleKuroMarketScheduledBots({ KURO_BACKEND_DB: fixture.db }, options);
  assert.equal(first.evaluated, 2);
  assert.equal(first.eventExtra?.skipped, false);
  assert.equal(fixture.calls.batches, 2);
  assert.equal(fixture.triggerState.market_signature, "KRTC:up");
  assert.equal(fixture.triggerState.last_event_run_at_ms, fixture.now);

  const retry = await handleKuroMarketScheduledBots({ KURO_BACKEND_DB: fixture.db }, options);
  assert.equal(retry.reason, "duplicate_batch");
  assert.equal(fixture.calls.batches, 2);
});


test("disabled BOT engine stops before reading market state or evaluating investors", async () => {
  const fixture = makeBatchDb({ enabled: 0 });
  const result = await handleKuroMarketScheduledBots(
    { KURO_BACKEND_DB: fixture.db },
    { scheduledTime: fixture.now, triggerType: "scheduled" }
  );
  assert.equal(result.skipped, true);
  assert.equal(result.reason, "market_bots_disabled");
  assert.equal(fixture.calls.batches, 0);
  assert.equal(fixture.trades.length, 0);
});

test("stop-aware transaction refuses to commit if BOTs were disabled mid-run", async () => {
  const fixture = makeBatchDb();
  const update = fixture.db.batch.bind(fixture.db);
  fixture.db.batch = async statements => {
    fixture.settings.enabled = 0;
    return update(statements);
  };
  const result = await handleKuroMarketScheduledBots(
    { KURO_BACKEND_DB: fixture.db },
    { scheduledTime: fixture.now, triggerType: "scheduled" }
  );
  assert.equal(result.skipped, true);
  assert.equal(result.reason, "duplicate_or_concurrent_batch");
  assert.equal(fixture.savedBatches.size, 0);
  assert.equal(fixture.trades.length, 0);
  assert.equal(fixture.runtime.last_run_at, null);
  assert.equal(fixture.calls.batches, 1);
});
