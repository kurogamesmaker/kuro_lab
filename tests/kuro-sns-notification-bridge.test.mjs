import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import snsWorker from "../test/kuro-sns-worker.js";
import { handleKuroSnsNotificationBridge } from "../kuro-economy-d1.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const SECRET = "bridge-test-secret-not-used-in-production";
const USER = "11111111-1111-4111-8111-111111111111";
const ACTOR = "22222222-2222-4222-8222-222222222222";
const NOTICE = "33333333-3333-4333-8333-333333333333";
const POST = "44444444-4444-4444-8444-444444444444";

async function sign(secret, timestamp, raw) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function signedRequest(url, secret, payload) {
  const timestamp = String(Date.now()), raw = JSON.stringify(payload), signature = await sign(secret, timestamp, raw);
  return new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-kuro-sns-timestamp": timestamp, "x-kuro-sns-signature": signature }, body: raw });
}
class CaptureD1 {
  constructor(changes = 1) { this.calls = []; this.changes = changes; }
  prepare(sql) {
    const owner = this;
    return { bind(...args) { return { run: async () => { owner.calls.push({ sql, args }); return { meta: { changes: owner.changes } }; } }; } };
  }
}

test("KURO LAB accepts authenticated SNS notifications and strips unapproved metadata", async () => {
  const db = new CaptureD1();
  const request = await signedRequest("https://kurolab.cc.cd/api/kuro-sns-notifications", SECRET, {
    action: "notification",
    notification: {
      id: NOTICE, recipient_id: USER, actor_id: ACTOR, type: "reply", created_at: "2026-12-05T00:00:00.000Z",
      notification_details: { post_id: POST, source: "attacker", body: "DM本文は保存しない", arbitrary: "drop-me" }
    }
  });
  const response = await handleKuroSnsNotificationBridge(request, { KURO_SNS_NOTIFICATION_SECRET: SECRET, KURO_BACKEND_DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, duplicate: false });
  assert.match(db.calls[0].sql, /INSERT OR IGNORE INTO notifications/);
  assert.deepEqual(JSON.parse(db.calls[0].args[7]), { source: "kurosns", post_id: POST });
  assert.equal(JSON.stringify(db.calls[0].args).includes("DM本文は保存しない"), false);
});

test("KURO LAB notification ingestion ignores repeated event IDs", async () => {
  const db = new CaptureD1(0);
  const request = await signedRequest("https://kurolab.cc.cd/api/kuro-sns-notifications", SECRET, {
    action: "notification", notification: { id: NOTICE, recipient_id: USER, actor_id: ACTOR, type: "like", created_at: Date.now() }
  });
  const response = await handleKuroSnsNotificationBridge(request, { KURO_SNS_NOTIFICATION_SECRET: SECRET, KURO_BACKEND_DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, duplicate: true });
});

test("KURO LAB rejects unsigned or invalidly signed events", async () => {
  const db = new CaptureD1();
  const request = new Request("https://kurolab.cc.cd/api/kuro-sns-notifications", {
    method: "POST", headers: { "content-type": "application/json", "x-kuro-sns-timestamp": String(Date.now()), "x-kuro-sns-signature": "0".repeat(64) },
    body: JSON.stringify({ action: "notification" })
  });
  const response = await handleKuroSnsNotificationBridge(request, { KURO_SNS_NOTIFICATION_SECRET: SECRET, KURO_BACKEND_DB: db });
  assert.equal(response.status, 401);
  assert.equal(db.calls.length, 0);
});

test("KURO LAB applies KURO SNS read sync to all mirrored notification databases", async () => {
  const backend = new CaptureD1();
  const admin = new CaptureD1();
  const store = new CaptureD1();
  const request = await signedRequest("https://kurolab.cc.cd/api/kuro-sns-notifications", SECRET, {
    action: "read", user_id: USER, ids: [NOTICE]
  });
  const response = await handleKuroSnsNotificationBridge(request, {
    KURO_SNS_NOTIFICATION_SECRET: SECRET,
    KURO_BACKEND_DB: backend,
    KURO_ADMIN_DB: admin,
    KURO_STORE_DB: store
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, updated: 1 });
  for (const db of [backend, admin, store]) {
    assert.equal(db.calls.length, 1);
    assert.match(db.calls[0].sql, /UPDATE notifications SET read_at/);
    assert.deepEqual(db.calls[0].args.slice(1), [USER, NOTICE]);
  }
});

test("KURO SNS accepts a valid signed LAB read-sync request", async () => {
  const db = new CaptureD1();
  const request = await signedRequest("https://api.kurosns.cc.cd/api/notifications/read-sync", SECRET, { action: "read", user_id: USER, ids: [NOTICE] });
  const response = await snsWorker.fetch(request, { KURO_SNS_NOTIFICATION_SECRET: SECRET, DB_SOCIAL: db, ALLOWED_ORIGIN: "" });
  assert.equal(response.status, 200);
  assert.match(db.calls[0].sql, /UPDATE notifications SET read_at/);
  assert.deepEqual(db.calls[0].args.slice(1), [USER, NOTICE]);
});

test("KURO SNS rejects invalid read-sync signatures without touching D1", async () => {
  const db = new CaptureD1();
  const request = new Request("https://api.kurosns.cc.cd/api/notifications/read-sync", {
    method: "POST", headers: { "content-type": "application/json", "x-kuro-sns-timestamp": String(Date.now()), "x-kuro-sns-signature": "f".repeat(64) },
    body: JSON.stringify({ action: "read_all", user_id: USER })
  });
  const response = await snsWorker.fetch(request, { KURO_SNS_NOTIFICATION_SECRET: SECRET, DB_SOCIAL: db, ALLOWED_ORIGIN: "" });
  assert.equal(response.status, 401);
  assert.equal(db.calls.length, 0);
});

const COMMUNITY = "66666666-6666-4666-8666-666666666666";
const CHANNEL = "77777777-7777-4777-8777-777777777777";

test("KURO LAB accepts community notifications and preserves safe community references", async () => {
  const db = new CaptureD1();
  const request = await signedRequest("https://kurolab.cc.cd/api/kuro-sns-notifications", SECRET, {
    action: "notification",
    notification: {
      id: NOTICE, recipient_id: USER, actor_id: ACTOR, type: "community", created_at: "2026-12-05T00:00:00.000Z",
      notification_details: { community_id: COMMUNITY, channel_id: CHANNEL, arbitrary: "drop-me" }
    }
  });
  const response = await handleKuroSnsNotificationBridge(request, { KURO_SNS_NOTIFICATION_SECRET: SECRET, KURO_BACKEND_DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, duplicate: false });
  assert.deepEqual(JSON.parse(db.calls[0].args[7]), {
    source: "kurosns", channel_id: CHANNEL, community_id: COMMUNITY
  });
});
