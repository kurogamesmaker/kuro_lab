import test from "node:test";
import assert from "node:assert/strict";
import worker from "./kuro-sns-worker.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const authUser = { id: USER_ID, email: "test@example.invalid" };
const profile = {
  id: USER_ID, username: "test_user", display_name: "テストユーザー",
  bio: "", avatar_url: "", website: "", social_links: {}, kuro_id: "KURO-TEST12345678"
};
const response = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "content-type": "application/json" }
});

function mockD1() {
  return {
    prepare(sql) {
      return {
        bind() {
          return {
            all: async () => ({ results: [] }),
            first: async () => null,
            run: async () => ({ success: true })
          };
        }
      };
    }
  };
}

test("KURO SNS notifications include KURO LAB admin messages and non-duplicated announcements", async t => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    calls.push({ url, method: init.method || "GET", body: init.body || null });
    if (url.pathname === "/auth/v1/user") return response(authUser);
    if (url.pathname === "/rest/v1/profiles") return response([profile]);
    if (url.pathname === "/rest/v1/admin_messages") return response([
      {
        id: "message-1", title: "KURO LABからのお知らせ", body: "メンテナンスのお知らせ",
        href: "/news/", audience: "all", recipient_id: null,
        created_at: "2026-12-05T05:00:00.000Z", service_scope: "all",
        portal_announcement_id: "announcement-1"
      },
      {
        id: "message-2", title: "個人宛て通知", body: "アカウントのお知らせ",
        href: null, audience: "user", recipient_id: USER_ID,
        created_at: "2026-12-05T04:00:00.000Z", service_scope: "lab",
        portal_announcement_id: null
      }
    ]);
    if (url.pathname === "/rest/v1/admin_message_reads") {
      return response([{ message_id: "message-1", read_at: "2026-12-05T06:00:00.000Z" }]);
    }
    if (url.pathname === "/rest/v1/portal_announcements") return response([
      { id: "announcement-1", title: "重複するお知らせ", body: "重複", href: "/news/", created_at: "2026-12-05T05:00:00.000Z" },
      { id: "announcement-2", title: "KURO LABのお知らせ", body: "新着情報", href: "/updates/", created_at: "2026-12-05T03:00:00.000Z" }
    ]);
    if (url.hostname === "kurolab.cc.cd" && url.pathname === "/api/kuro-economy/notifications") return response({
      notifications: [
        { id: "33333333-3333-4333-8333-333333333333", type: "coin_reward", created_at: "2026-12-05T02:00:00.000Z", read_at: null, notification_details: { amount: 25, description: "ゲーム報酬", balanceAfter: 125 } },
        { id: "44444444-4444-4444-8444-444444444444", type: "level_up", created_at: "2026-12-05T01:00:00.000Z", read_at: null, notification_details: { fromLevel: 2, toLevel: 3 } },
        { id: "55555555-5555-4555-8555-555555555555", type: "like", created_at: "2026-12-05T00:00:00.000Z", read_at: null, notification_details: {} }
      ]
    });
    throw new Error("Unexpected mocked request: " + url.pathname);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await worker.fetch(new Request("https://api.kurosns.cc.cd/api/notifications", {
    headers: { authorization: "Bearer test-access-token" }
  }), {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "test-publishable-key",
    DB_SOCIAL: mockD1()
  });

  assert.equal(result.status, 200);
  const notifications = await result.json();
  assert.equal(notifications.length, 5);
  const admin = notifications.find(item => item.id === "lab-admin:message-1");
  assert.equal(admin.read, true);
  assert.equal(admin.source, "KURO LAB");
  assert.equal(notifications.find(item => item.id === "lab-admin:message-2").read, false);
  assert.ok(notifications.some(item => item.id === "lab-announcement:announcement-2"));
  assert.equal(notifications.some(item => item.id === "lab-announcement:announcement-1"), false);
  assert.ok(notifications.some(item => item.id === "lab-economy:33333333-3333-4333-8333-333333333333" && item.text.includes("+25 P")));
  assert.ok(notifications.some(item => item.id === "lab-economy:44444444-4444-4444-8444-444444444444" && item.text.includes("レベルアップ")));
  assert.equal(notifications.some(item => item.id === "lab-economy:55555555-5555-4555-8555-555555555555"), false);
  assert.ok(calls.some(call => call.url.pathname === "/rest/v1/admin_messages"));
  assert.ok(calls.some(call => call.url.pathname === "/rest/v1/portal_announcements"));
});
