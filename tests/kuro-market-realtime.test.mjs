import test from "node:test";
import assert from "node:assert/strict";
import { KuroMarketRealtime } from "../kuro-market-realtime.js";

test("market realtime alarm broadcasts one-second quote, FX and executed volume snapshots", async () => {
  const sent = [];
  const values = new Map([["lastPublishedAt", 1000]]);
  const socket = { send(value) { sent.push(JSON.parse(value)); }, close() {} };
  const state = {
    getWebSockets: () => [socket],
    storage: {
      async get(key) { return values.get(key) ?? null; },
      async put(key, value) { values.set(key, value); },
      async setAlarm(value) { values.set("alarm", value); }
    }
  };
  const marketState = {
    cos: [
      { s: "AAA", p: 12, o: 10 },
      { s: "BBB", p: 20, o: 20 }
    ],
    fx: [{ k: "KCO/USD", v: 1.2, o: 1.1 }],
    priceHistory: {
      AAA: [[1500, 11, 2], [1750, 12, 3]],
      BBB: []
    }
  };
  const env = { KURO_BACKEND_DB: { prepare(sql) {
    assert.match(sql, /market_shared_state/);
    return { async first() { return { state_json: JSON.stringify(marketState), version: 9 }; } };
  } } };
  const realtime = new KuroMarketRealtime(state, env);
  await realtime.alarm();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "market_tick");
  assert.equal(sent[0].version, 9);
  assert.equal(sent[0].quotes.find(item => item.s === "AAA").p, 12);
  assert.equal(sent[0].average, 12);
  assert.equal(sent[0].fx[0].v, 1.2);
  assert.deepEqual(sent[0].trades.AAA.map(item => item.v), [2, 3]);
  assert.equal(Math.floor(values.get("lastPublishedAt") / 1000) * 1000, sent[0].timestamp);
  assert.ok(values.get("alarm") > sent[0].timestamp);
});

test("market realtime alarm does not query D1 when no browser sockets are connected", async () => {
  let queried = false;
  const state = { getWebSockets: () => [], storage: { async getAlarm() { return null; } } };
  const env = { KURO_BACKEND_DB: { prepare() { queried = true; throw new Error("should not query"); } } };
  await new KuroMarketRealtime(state, env).alarm();
  assert.equal(queried, false);
});

test("market realtime responds to ping messages", () => {
  let message = "";
  new KuroMarketRealtime({}, {}).webSocketMessage({ send(value) { message = value; } }, "ping");
  assert.equal(message, "pong");
});
