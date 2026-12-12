import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseSide,
  buyQuantity,
  handleKuroMarketScheduledBots
} from "../market-bots-d1.js";

function makeBatchDb() {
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
  const calls = { batches: 0, statements: 0 };

  const db = {
    calls,
    prepare(sql) {
      const make = values => ({
        sql,
        values,
        bind(...nextValues) { return make(nextValues); },
        async first() {
          if (/FROM market_bot_settings/.test(sql)) {
            return { enabled: 1, max_trades_per_tick: 6, cooldown_seconds: 120 };
          }
          if (/FROM market_shared_state/.test(sql)) return shared;
          if (/FROM market_bot_runtime/.test(sql)) return runtime;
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
  return { db, shared, runtime, savedBatches, trades, calls, now };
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
