import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const adminConsole = readFileSync(new URL("../supabase/functions/admin-console/index.ts", import.meta.url), "utf8");

test("Admin overview does not depend on retired SNS or chat endpoints", () => {
  assert.equal(adminConsole.includes("/api/kuro-d1/sns-posts"), false);
  assert.equal(adminConsole.includes("/api/kuro-d1/chat-admin-stats"), false);
  assert.match(adminConsole, /sns_metrics_available:\s*false/);
  assert.match(adminConsole, /chat_metrics_available:\s*false/);
});

test("Admin portal announcement actions use the existing secured D1 admin-content API", () => {
  assert.equal(adminConsole.includes('from("portal_announcements")'), false);
  assert.match(adminConsole, /"list_announcements",\s*"save_announcement",\s*"unpublish_announcement"/);
  assert.match(adminConsole, /callD1AdminContent\(req,\s*\{\s*action:\s*"save_announcement"/);
  assert.match(adminConsole, /action:\s*"unpublish_announcement"/);
});

test("cross-service Admin messages keep their existing compatibility projection", () => {
  assert.match(adminConsole, /admin\.from\("admin_messages"\)\.upsert/);
  assert.match(adminConsole, /serviceScope, recipientId, portalAnnouncementId/);
});
