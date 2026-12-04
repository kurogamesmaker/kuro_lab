import test from "node:test";
import assert from "node:assert/strict";

import { handleKuroD1PortalAnnouncements } from "../kuro-portal-announcements-d1.js";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("portal announcements are read from Backend D1 for an authenticated KURO account", async () => {
  const originalFetch = globalThis.fetch;
  let capturedSql = "";
  let capturedValues = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://cprvpphlfpmiegjiutjn.supabase.co/auth/v1/user");
    assert.equal(options.headers.Authorization, "Bearer test-access-token");
    return new Response(JSON.stringify({ id: USER_ID, is_anonymous: false }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const db = {
      prepare(sql) {
        capturedSql = sql;
        return {
          bind(...values) {
            capturedValues = values;
            return {
              async all() {
                return {
                  results: [{
                    id: "announcement-1",
                    title: "Test",
                    body: "Published announcement",
                    href: "/",
                    created_at: "2026-12-04T00:00:00.000Z"
                  }]
                };
              }
            };
          }
        };
      }
    };
    const response = await handleKuroD1PortalAnnouncements(
      new Request("https://kurolab.cc.cd/api/kuro-d1/portal-announcements", {
        headers: { Authorization: "Bearer test-access-token" }
      }),
      { KURO_BACKEND_DB: db }
    );
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.source, "cloudflare-d1");
    assert.equal(payload.announcements.length, 1);
    assert.match(capturedSql, /FROM portal_announcements/);
    assert.match(capturedSql, /WHERE published=1/);
    assert.deepEqual(capturedValues, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("portal announcements reject unauthenticated requests", async () => {
  const response = await handleKuroD1PortalAnnouncements(
    new Request("https://kurolab.cc.cd/api/kuro-d1/portal-announcements"),
    { KURO_BACKEND_DB: { prepare() { throw new Error("must not query D1"); } } }
  );
  assert.equal(response.status, 401);
});

test("portal announcements accept an empty D1 result set", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
  try {
    const response = await handleKuroD1PortalAnnouncements(
      new Request("https://kurolab.cc.cd/api/kuro-d1/portal-announcements", {
        headers: { Authorization: "Bearer test-access-token" }
      }),
      { KURO_BACKEND_DB: { prepare() { return { async all() { return { results: null }; } }; } } }
    );
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(payload.announcements, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
