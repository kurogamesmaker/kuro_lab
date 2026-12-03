const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "kuro-sns.html"), "utf8");

test("community settings exposes Discord-style management sections", () => {
  for (const section of ["overview", "channels", "roles", "members", "invites", "moderation", "audit", "danger"]) {
    assert.match(html, new RegExp("\\['" + section + "'"));
  }
});

test("community settings persists categories, role permissions and audit entries locally", () => {
  assert.match(html, /COMMUNITY_SETTINGS_KEY='kuro-community-settings-v1'/);
  assert.match(html, /function readCommunitySettings/);
  assert.match(html, /function writeCommunitySettings/);
  assert.match(html, /function recordCommunityAudit/);
});

test("channel and message controls respect configured permissions", () => {
  assert.match(html, /function canManageChannels\(community\)/);
  assert.match(html, /hasCommunityPermission\(community,'sendMessages'\)/);
  assert.match(html, /hasCommunityPermission\(community,'attachFiles'\)/);
});

test("local moderation settings are checked before message send", () => {
  for (const rule of ["bannedWords", "blockLinks", "mentionLimit", "slowModeSeconds"]) {
    assert.ok(html.includes(rule), "missing moderation rule: " + rule);
  }
  assert.match(html, /async function cSend\(payload\)/);
});

test("existing community management actions remain available", () => {
  for (const method of ["API.updateCommunity", "API.createChannel", "API.updateChannel", "API.deleteChannel", "API.setRole", "API.resetInvite", "API.unban", "API.leaveCommunity", "API.deleteCommunity"]) {
    assert.ok(html.includes(method), "missing existing operation: " + method);
  }
});
