import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleKuroD1UsageEvents } from "../kuro-usage-events-d1.js";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SPOOFED_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VISITOR_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SESSION_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ORIGIN = "https://kurolab.cc.cd";

function fakeDb() {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        bind(...values) {
          const statement = { sql, values };
          statements.push(statement);
          return statement;
        }
      };
    },
    async batch(batch) {
      return batch.map(() => ({ meta: { changes: 1 } }));
    }
  };
}

async function withAuth(run, user = { id: USER_ID, is_anonymous: false }) {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async input => {
    requests.push(String(input));
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify(user), { status: 200 });
    }
    throw new Error("Unexpected fetch target: " + String(input));
  };
  try {
    return await run(requests);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function post(body, token = "a.b.c", origin = ORIGIN) {
  return new Request("https://kurolab.cc.cd/api/kuro-d1/usage-events", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + token,
      "Origin": origin,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

test("verified user telemetry writes D1 usage rows and updates the shared activity timeline", async () => {
  await withAuth(async requests => {
    const db = fakeDb();
    const response = await handleKuroD1UsageEvents(post({
      visitorId: VISITOR_ID,
      sessionId: SESSION_ID,
      events: [
        {
          user_id: SPOOFED_ID,
          visitor_id: VISITOR_ID,
          session_id: SESSION_ID,
          event_name: "page_view",
          page_key: "games"
        },
        {
          user_id: SPOOFED_ID,
          visitor_id: VISITOR_ID,
          session_id: SESSION_ID,
          event_name: "api_error",
          page_key: "games",
          service_key: "supabase_edge",
          status_code: 502,
          error_code: "upstream-error"
        }
      ]
    }), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ok, true);
    assert.equal(result.accepted, 2);
    assert.equal(result.identity, "authenticated");
    assert.equal(result.source, "cloudflare-d1");
    assert.equal(db.statements.length, 3);
    assert.match(db.statements[0].sql, /INSERT INTO usage_events/);
    assert.equal(db.statements[0].values[1], USER_ID);
    assert.notEqual(db.statements[0].values[1], SPOOFED_ID);
    assert.equal(db.statements[0].values[4], "page_view");
    assert.equal(db.statements[1].values[4], "api_error");
    assert.equal(db.statements[1].values[7], "supabase_edge");
    assert.equal(db.statements[1].values[8], 502);
    assert.match(db.statements[2].sql, /INSERT INTO user_last_activity/);
    assert.equal(db.statements[2].values[0], USER_ID);
    assert.equal(db.statements[2].values[2], "games");
    assert.equal(db.statements[2].values[3], "portal");
    assert.ok(requests.some(url => url.endsWith("/auth/v1/user")));
  });
});

test("SNS page-view events preserve the sns activity source", async () => {
  await withAuth(async () => {
    const db = fakeDb();
    const response = await handleKuroD1UsageEvents(post({
      events: [{ event_name: "page_view", page_key: "sns" }]
    }), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.identity, "authenticated");
    assert.equal(db.statements.length, 2);
    assert.match(db.statements[1].sql, /INSERT INTO user_last_activity/);
    assert.equal(db.statements[1].values[0], USER_ID);
    assert.equal(db.statements[1].values[2], "sns");
    assert.equal(db.statements[1].values[3], "sns");
  });
});

test("KURO Games origins are allowed for D1 usage events", async () => {
  for (const origin of ["https://kurogame.cc.cd", "https://www.kurogame.cc.cd"]) {
    const db = fakeDb();
    const response = await handleKuroD1UsageEvents(post({
      events: [{ event_name: "page_view", page_key: "games" }]
    }, "sb_publishable_example", origin), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.identity, "guest");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal(db.statements.length, 1);
  }
});

test("guest telemetry never accepts a client-supplied account ID or updates account activity", async () => {
  const db = fakeDb();
  const response = await handleKuroD1UsageEvents(post({
    events: [{
      user_id: USER_ID,
      visitor_id: VISITOR_ID,
      session_id: SESSION_ID,
      event_name: "page_view",
      page_key: "/"
    }]
  }, "sb_publishable_example"), { KURO_ADMIN_DB: db });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.identity, "guest");
  assert.equal(db.statements.length, 1);
  assert.equal(db.statements[0].values[1], null);
  assert.match(db.statements[0].sql, /INSERT INTO usage_events/);
});

test("anonymous Auth identities are stored as guests, not account activity", async () => {
  await withAuth(async () => {
    const db = fakeDb();
    const response = await handleKuroD1UsageEvents(post({
      events: [{ event_name: "session_start", page_key: "home" }]
    }), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.identity, "guest");
    assert.equal(db.statements.length, 1);
    assert.equal(db.statements[0].values[1], null);
  }, { id: USER_ID, is_anonymous: true });
});

test("usage endpoint rejects unsupported events, oversized batches, and unknown origins", async () => {
  const db = fakeDb();
  const invalid = await handleKuroD1UsageEvents(post({
    events: [{ event_name: "admin_override", page_key: "admin" }]
  }), { KURO_ADMIN_DB: db });
  assert.equal(invalid.status, 400);

  const oversized = await handleKuroD1UsageEvents(post({
    events: Array.from({ length: 31 }, () => ({ event_name: "page_view" }))
  }, "sb_publishable_example"), { KURO_ADMIN_DB: db });
  assert.equal(oversized.status, 400);

  const badOrigin = await handleKuroD1UsageEvents(post({
    events: [{ event_name: "page_view" }]
  }, "sb_publishable_example", "https://attacker.example"), { KURO_ADMIN_DB: db });
  assert.equal(badOrigin.status, 403);
  assert.equal(db.statements.length, 0);
});


test("data sync acknowledges old PostgreSQL outbox rows without overwriting D1-owned usage and activity", () => {
  const sync = fs.readFileSync(new URL("../kuro-data-sync.js", import.meta.url), "utf8");
  const start = sync.indexOf("const D1_ALWAYS_AUTHORITATIVE_TABLES");
  const end = sync.indexOf("const D1_AUTHORITATIVE_TABLES", start);
  assert.ok(start >= 0 && end > start);
  const authority = sync.slice(start, end);
  assert.match(authority, /"usage_events"/);
  assert.match(authority, /"user_last_activity"/);
  assert.match(authority, /"feature_flags"/);
});


test("portal browser telemetry writes to Cloudflare D1 instead of Supabase PostgREST", () => {
  const portal = fs.readFileSync(new URL("../portal.js", import.meta.url), "utf8");
  const queueStart = portal.indexOf("function queueUsageEvent(");
  const trackingEnd = portal.indexOf("function activateUsageTracking(", queueStart);
  assert.ok(queueStart >= 0 && trackingEnd > queueStart);
  const implementation = portal.slice(queueStart, trackingEnd);
  assert.match(implementation, /kuroNativeFetch\(["']\/api\/kuro-d1\/usage-events/);
  assert.match(implementation, /db\.auth\.getSession\(\)/);
  assert.doesNotMatch(implementation, /db\.from\(["']usage_events["']\)/);
  assert.doesNotMatch(implementation, /user_id\s*:/);
});
