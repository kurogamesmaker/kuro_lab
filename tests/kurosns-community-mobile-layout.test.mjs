import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "mobile", "index.html"), "utf8");

test("mobile community provides navigation from chat back to channel selection", () => {
  assert.ok(html.includes('id="community-mobile-back"'));
  assert.ok(html.includes("communityView.classList.add('mobile-channel-open')"));
  assert.ok(html.includes("$('#view-community').classList.remove('mobile-channel-open')"));
  assert.ok(html.includes("$('#community-mobile-back').onclick"));
});

test("mobile community stacks community and channel selection above the full-width chat", () => {
  assert.ok(html.includes('id="kuroCommunityMobileLayout"'));
  assert.ok(html.includes('body.kuro-mobile-app #view-community>.rail'));
  assert.ok(html.includes('body.kuro-mobile-app #view-community>.chpanel'));
  assert.ok(html.includes('body.kuro-mobile-app #view-community.mobile-channel-open>.msgpane'));
});

test("mobile community member list is a closable slide-over panel", () => {
  assert.ok(html.includes('id="community-members-close"'));
  assert.ok(html.includes("$('#community-members-close').onclick"));
  assert.ok(html.includes('body.kuro-mobile-app #view-community>.members.show'));
});
