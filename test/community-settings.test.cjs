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


test("community audit log supports searchable categories, actor identity and exports", () => {
  assert.match(html, /function communityAuditCategory\(action\)/);
  assert.match(html, /actorId:ME&&ME\.id/);
  assert.match(html, /settings\.auditLog=settings\.auditLog\.slice\(0,1000\)/);
  assert.match(html, /JSON\.stringify\(\{format:'kuro-community-audit'/);
  assert.match(html, /text\/csv;charset=utf-8/);
  assert.match(html, /community-audit-tools/);
});

test("community backup exports channels, messages and settings with guarded restoration", () => {
  assert.match(html, /function createCommunityBackupData\(community\)/);
  assert.match(html, /format:'kuro-community-backup',version:1/);
  assert.match(html, /function restoreCommunityBackupData\(community,backup\)/);
  assert.match(html, /String\(backup\.community\.id\)!==String\(community&&community\.id\)/);
  assert.match(html, /totalMessages>50000/);
  assert.match(html, /target\.channels=channels/);
  assert.match(html, /recordCommunityAudit\(community,'バックアップを復元'/);
});

test("community backup preserves current membership, bans and invite credentials", () => {
  assert.match(html, /const next=JSON\.parse\(JSON\.stringify\(source\)\),target=next\.comms\[index\]/);
  assert.match(html, /oldIds\.forEach\(id=>\{delete next\.chm\[id\]\}\);target\.channels=channels/);
  assert.match(html, /メンバー一覧・BAN一覧・招待コード・アカウント情報は復元対象に含めません/);
});

test("community notifications support channel overrides and permission-gated desktop alerts", () => {
  assert.match(html, /notificationMode:'all',channelNotifications:\{\},desktopNotifications:false/);
  assert.match(html, /function notifyCommunityMessageUpdates\(messages,community,channel\)/);
  assert.match(html, /window\.Notification\.permission==='granted'/);
  assert.match(html, /settings\.channelNotifications\[String\(channel\.id\)\]/);
  assert.match(html, /ブラウザ通知を許可/);
  assert.match(html, /ページを閉じた状態でのプッシュ通知.*未対応/);
});

test("analytics dashboard is not added to community settings", () => {
  assert.doesNotMatch(html, /\['analytics'/);
});


test("local community messages keep their author and respect moderation permissions", () => {
  assert.match(html, /chMessages:async i=>\{/);
  assert.match(html, /const mine=m\.uid!=null\?String\(m\.uid\)===String\(d\.user\.id\):String\(m\.handle\|\|'\'\)===String\(d\.user\.handle\|\|'\''\)/);
  assert.match(html, /canDelete:mine\|\|canModerate/);
  assert.match(html, /sendChMessage:async\(i,b\)=>mut\(d=>\{\(d\.chm\[i\]=d\.chm\[i\]\|\|\[\]\)\.push\(\{id:uid\(\),uid:d\.user\.id/);
});
