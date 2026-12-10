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

test("mobile-only helper controls stay hidden on wider layouts", () => {
  assert.ok(html.includes(".community-mobile-back,.community-mobile-members-head{display:none}"));
  assert.ok(html.includes("body.kuro-mobile-app #view-community .community-mobile-members-head{"));
});

test("mobile community management and chat controls have practical touch targets", () => {
  assert.ok(html.includes("min-height:40px;padding:0 10px"));
  assert.ok(html.includes("min-height:40px;padding:0 8px"));
  assert.ok(html.includes("width:40px;height:40px;min-width:40px"));
  assert.ok(html.includes(".chrow .gear{display:flex;right:3px;top:4px;width:40px;height:40px"));
  assert.ok(html.includes(".chrow .ch{padding-right:48px}"));
  assert.ok(html.includes(".msghead .search.sm{"));
  assert.ok(html.includes("grid-column:1/-1;grid-row:2;width:100%;max-width:none;height:40px"));
  assert.ok(html.includes(".composer2 .iconbtn{width:40px;height:40px;flex:0 0 40px}"));
  assert.ok(html.includes("#community-members-close{"));
  assert.ok(html.includes("place-items:center;width:40px;height:40px"));
});

test("mobile community member list is a closable slide-over panel", () => {
  assert.ok(html.includes('id="community-members-close"'));
  assert.ok(html.includes("$('#community-members-close').onclick"));
  assert.ok(html.includes('body.kuro-mobile-app #view-community>.members.show'));
});
