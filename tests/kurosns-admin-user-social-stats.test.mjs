import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import snsWorker, { handleKuroAdminUserSocialStats } from "../cloudflare/kuro-sns-api/worker.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const SECRET = "test-only-kuro-sns-admin-stats-secret";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const POST_1 = "22222222-2222-4222-8222-222222222222";
const POST_2 = "33333333-3333-4333-8333-333333333333";
const COMMENT_1 = "44444444-4444-4444-8444-444444444444";

async function sign(timestamp, raw) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function signedRequest(url, payload) {
  const timestamp = String(Date.now());
  const raw = JSON.stringify(payload);
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-kuro-sns-timestamp": timestamp,
      "x-kuro-sns-signature": await sign(timestamp, raw)
    },
    body: raw
  });
}

class FakeD1 {
  constructor(name) { this.name = name; this.calls = []; }
  prepare(sql) {
    const owner = this;
    return {
      bind(...args) {
        return {
          async first() {
            owner.calls.push({ method: "first", sql, args });
            if (sql.includes("FROM post_reactions WHERE reaction='like'")) return { total: 4 };
            if (sql.includes("FROM comment_reactions WHERE reaction='like'")) return { total: 3 };
            if (sql.includes("SELECT (SELECT COUNT(*) FROM post_reactions WHERE user_id=?")) return { total: 8 };
            if (sql.includes("AS followers")) return { followers: 9, following: 11 };
            if (sql.includes("FROM posts WHERE author_id=? AND parent_id IS NULL")) return { total: 10 };
            if (sql.includes("FROM posts WHERE author_id=? AND parent_id IS NOT NULL")) return { total: 2 };
            if (sql.includes("FROM comments WHERE author_id=?")) return { total: 6 };
            if (sql.includes("FROM direct_messages")) return { total: 17 };
            if (sql.includes("FROM group_messages")) return { total: 5 };
            if (sql.includes("FROM group_members")) return { total: 3 };
            if (sql.includes("FROM direct_participants")) return { total: 4 };
            return { total: 0 };
          },
          async all() {
            owner.calls.push({ method: "all", sql, args });
            if (sql.includes("SELECT id FROM posts WHERE author_id=?")) {
              return { results: [{ id: POST_1 }, { id: POST_2 }] };
            }
            if (sql.includes("FROM comments WHERE author_id=?")) {
              return { results: [{ id: COMMENT_1 }] };
            }
            return { results: [] };
          }
        };
      }
    };
  }
}

function makeEnv() {
  return {
    KURO_SNS_NOTIFICATION_SECRET: SECRET,
    DB_POSTS: new FakeD1("posts"),
    DB_COMMENTS: new FakeD1("comments"),
    DB_LIKES: new FakeD1("likes"),
    DB_SOCIAL: new FakeD1("social"),
    DB_DM: new FakeD1("dm"),
    DB_GROUP: new FakeD1("group")
  };
}

test("signed KURO Admin request reads all user statistics from the live SNS D1 bindings", async () => {
  const env = makeEnv();
  const request = await signedRequest("https://api.kurosns.cc.cd/api/admin/user-social-stats", {
    action: "get_user_social_stats",
    user_id: USER_ID
  });

  const response = await snsWorker.fetch(request, env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.deepEqual(result.social, {
    available: true,
    posts: 10,
    replies: 8,
    likes_given: 8,
    likes_received: 7,
    followers: 9,
    following: 11,
    direct_messages_sent: 17,
    group_messages_sent: 5,
    groups_joined: 3,
    direct_conversations: 4,
    source: "kurosns-live-d1"
  });

  const dmQuery = env.DB_DM.calls.find(call => call.sql.includes("FROM direct_messages"));
  assert.match(dmQuery.sql, /deleted_at IS NULL/);
  assert.ok(dmQuery.sql.includes("json_extract(payload,'$.callHistory') IS NULL"));
  const groupQuery = env.DB_GROUP.calls.find(call => call.sql.includes("FROM group_messages"));
  assert.match(groupQuery.sql, /deleted_at IS NULL/);
  assert.match(groupQuery.sql, /json_extract\(payload,'\$.systemEvent'\) IS NULL/);
  const joinedQuery = env.DB_GROUP.calls.find(call => call.sql.includes("FROM group_members"));
  assert.match(joinedQuery.sql, /left_at IS NULL/);
  assert.ok(env.DB_DM.calls.some(call => call.sql.includes("COUNT(DISTINCT conversation_id)")));
  assert.ok(env.DB_SOCIAL.calls.some(call => call.sql.includes("followed_id")));
});

test("KURO SNS stats endpoint rejects invalid HMAC signatures before querying D1", async () => {
  const env = makeEnv();
  const request = new Request("https://api.kurosns.cc.cd/api/admin/user-social-stats", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-kuro-sns-timestamp": String(Date.now()),
      "x-kuro-sns-signature": "0".repeat(64)
    },
    body: JSON.stringify({ action: "get_user_social_stats", user_id: USER_ID })
  });
  const response = await handleKuroAdminUserSocialStats(request, env);
  assert.equal(response.status, 401);
  for (const db of Object.values(env).filter(value => value instanceof FakeD1)) {
    assert.equal(db.calls.length, 0);
  }
});

test("KURO SNS stats endpoint rejects arbitrary actions and invalid user IDs", async () => {
  const env = makeEnv();
  const badAction = await signedRequest("https://api.kurosns.cc.cd/api/admin/user-social-stats", {
    action: "delete_everything",
    user_id: USER_ID
  });
  assert.equal((await handleKuroAdminUserSocialStats(badAction, env)).status, 400);

  const badUser = await signedRequest("https://api.kurosns.cc.cd/api/admin/user-social-stats", {
    action: "get_user_social_stats",
    user_id: "not-a-uuid"
  });
  assert.equal((await handleKuroAdminUserSocialStats(badUser, env)).status, 400);
  for (const db of Object.values(env).filter(value => value instanceof FakeD1)) {
    assert.equal(db.calls.length, 0);
  }
});

test("KURO Admin no longer falls back to old chat mirror tables for SNS statistics", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const source = fs.readFileSync(path.join(root, "kuro-economy-d1.js"), "utf8");
  const start = source.indexOf("async function readKuroAdminUserDetailExtras");
  const end = source.indexOf("async function handlePublicStickers", start);
  assert.ok(start >= 0 && end > start);
  const detail = source.slice(start, end);
  assert.match(detail, /fetchKuroSnsAdminUserStats\(env, userId\)/);
  assert.doesNotMatch(detail, /FROM chat_messages|FROM group_chat_messages|FROM post_likes|FROM post_replies|FROM chat_conversations/);
});
