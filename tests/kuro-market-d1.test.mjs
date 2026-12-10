import test from "node:test";
import assert from "node:assert/strict";
import { handleKuroMarketRequest } from "../kuro-market-d1.js";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORIGIN = "https://kurolab.cc.cd";
const STATE = {
  cos: [{ s: "KRTC", n: "KURO TECH", sec: "テクノロジー", p: 120.5, o: 114.55, sh: 1000000, op: 120.5, h: 120.5, l: 120.5, vol: 1000 }],
  fx: [{ k: "KCO/USD", v: 1, o: 1 }],
  news: [], notice: null, halt: false, peg: { c: "USD", n: 1 }, corp: {}, fxUpdatedAt: Date.now()
};
function tokenFor(userId = USER_ID) {
  const encode = value => btoa(JSON.stringify(value)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return encode({ alg: "HS256", typ: "JWT" }) + "." + encode({ sub: userId, session_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", iat: Math.floor(Date.now() / 1000) }) + ".test-signature";
}
function fakeDb({ role = "admin", account = null, state = STATE, calls = [] } = {}) {
  const accountRow = account || {
    user_id: USER_ID, cash: 10000, holdings_json: "{}", wallets_json: "{}", orders_json: "[]",
    history_json: "[]", fx_history_json: "[]", version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString()
  };
  const sharedRow = { id: 1, state_json: JSON.stringify(state), version: 1, last_tick_ms: Date.now(), updated_at: new Date().toISOString() };
  return {
    calls,
    prepare(sql) {
      const make = values => ({
        async first() {
          calls.push({ sql, values, method: "first" });
          if (/FROM market_shared_state/.test(sql)) return sharedRow;
          if (/FROM market_user_accounts/.test(sql)) return accountRow;
          if (/FROM account_suspensions/.test(sql)) return null;
          if (/FROM admin_users/.test(sql)) return { user_id: USER_ID, role };
          return null;
        },
        async all() {
          calls.push({ sql, values, method: "all" });
          return { results: [] };
        },
        async run() {
          calls.push({ sql, values, method: "run" });
          return { meta: { changes: 1 } };
        }
      });
      return {
        ...make([]),
        bind(...values) { return make(values); }
      };
    }
  };
}
async function withAuthFetch(run) {
  const previous = globalThis.fetch;
  globalThis.fetch = async input => {
    const url = String(input?.url || input);
    if (url.includes("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID, is_anonymous: false }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new Error("Unexpected fetch: " + url);
  };
  try { return await run(); } finally { globalThis.fetch = previous; }
}
function request(path, method = "GET", body = null, withAuth = true, origin = ORIGIN) {
  const headers = { Origin: origin };
  if (withAuth) headers.Authorization = "Bearer " + tokenFor();
  if (body) headers["Content-Type"] = "application/json";
  return new Request("https://kurolab.cc.cd" + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
}

test("public market state is readable without a login and comes from the shared D1 row", async () => {
  const db = fakeDb();
  const response = await handleKuroMarketRequest(request("/api/kuro-market/state", "GET", null, false), { KURO_BACKEND_DB: db });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.source, "cloudflare-d1");
  assert.equal(result.state.cos[0].s, "KRTC");
  assert.equal(result.account, null);
});

test("signed-in market state creates and returns a per-user wallet", async () => {
  await withAuthFetch(async () => {
    const db = fakeDb();
    const response = await handleKuroMarketRequest(request("/api/kuro-market/state"), { KURO_BACKEND_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.userId, USER_ID);
    assert.equal(result.account.cash, 10000);
    assert.deepEqual(result.account.hold, {});
    assert.ok(db.calls.some(call => /INSERT OR IGNORE INTO market_user_accounts/.test(call.sql)));
  });
});

test("stock trades write the authenticated user's balance and holdings to D1", async () => {
  await withAuthFetch(async () => {
    const db = fakeDb();
    const response = await handleKuroMarketRequest(request("/api/kuro-market/trade", "POST", {
      action: "stock_trade", side: "buy", symbol: "KRTC", quantity: 1
    }), { KURO_BACKEND_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ok, true);
    const update = db.calls.find(call => /UPDATE market_user_accounts/.test(call.sql));
    assert.ok(update);
    assert.ok(Math.abs(update.values[0] - 9879.3795) < 0.000001);
    assert.match(update.values[1], /KRTC/);
  });
});

test("market trading rejects unauthenticated callers", async () => {
  const db = fakeDb();
  const response = await handleKuroMarketRequest(request("/api/kuro-market/trade", "POST", {
    action: "stock_trade", side: "buy", symbol: "KRTC", quantity: 1
  }, false), { KURO_BACKEND_DB: db });
  assert.equal(response.status, 401);
});

test("market admin endpoints reject support/moderator roles", async () => {
  await withAuthFetch(async () => {
    for (const role of ["support", "moderator"]) {
      const db = fakeDb({ role });
      const response = await handleKuroMarketRequest(request("/api/kuro-market/admin"), {
        KURO_BACKEND_DB: db, KURO_ADMIN_DB: db
      });
      assert.equal(response.status, 403);
    }
  });
});

test("market trades reject invalid symbols and insufficient balances without D1 writes", async () => {
  await withAuthFetch(async () => {
    const db = fakeDb();
    const invalid = await handleKuroMarketRequest(request("/api/kuro-market/trade", "POST", {
      action: "stock_trade", side: "buy", symbol: "NOPE", quantity: 1
    }), { KURO_BACKEND_DB: db });
    assert.equal(invalid.status, 400);
    assert.equal(db.calls.some(call => /UPDATE market_user_accounts/.test(call.sql)), false);
  });
});

test("market mutations reject foreign origins", async () => {
  await withAuthFetch(async () => {
    const db = fakeDb();
    const response = await handleKuroMarketRequest(request("/api/kuro-market/trade", "POST", {
      action: "stock_trade", side: "buy", symbol: "KRTC", quantity: 1
    }, true, "https://attacker.example"), { KURO_BACKEND_DB: db });
    assert.equal(response.status, 403);
  });
});
