const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "kuro-sns.html"), "utf8");

test("community settings exposes Discord-style management sections", () => {
  for (const section of ["overview", "channels", "roles", "members", "invites", "moderation", "notifications", "danger"]) {
    assert.match(html, new RegExp("\\['" + section + "'"));
  }
});

test("community settings persists categories, role permissions and custom role assignments locally", () => {
  assert.match(html, /COMMUNITY_SETTINGS_KEY='kuro-community-settings-v1'/);
  assert.match(html, /function readCommunitySettings/);
  assert.match(html, /function writeCommunitySettings/);
  assert.match(html, /customRoles:\[\],memberCustomRoles:\{\}/);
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
  assert.match(html, /sendChMessage:async\(i,b\)=>mut\(d=>\{const message=\{id:uid\(\),uid:d\.user\.id/);\n  assert.match(html, /if\(b\.replyTo\)message\.replyTo=b\.replyTo/);\n  assert.match(html, /reactChMessage:async\(ch,id,emoji\)=>mut/);
});


test("community settings no longer exposes audit or backup tools", () => {
  assert.doesNotMatch(html, /\['audit'/);
  assert.doesNotMatch(html, /\['backup'/);
  assert.doesNotMatch(html, /function renderAudit/);
  assert.doesNotMatch(html, /function renderBackup/);
  assert.doesNotMatch(html, /function createCommunityBackupData/);
  assert.doesNotMatch(html, /function restoreCommunityBackupData/);
});

test("owners can create, edit and delete custom colored roles with individual permissions", () => {
  assert.match(html, /function renderRoles\(\)/);
  assert.match(html, /オリジナルロールを作成/);
  assert.match(html, /type='color'/);
  assert.match(html, /role\.permissions=Object\.fromEntries/);
  assert.match(html, /settings\.customRoles=settings\.customRoles\.filter/);
  assert.match(html, /customRoles\.length>=50/);
});

test("members can receive multiple custom roles and permissions combine with standard roles", () => {
  assert.match(html, /memberCustomRoles\[String\(member\.id\)\]/);
  assert.match(html, /current\.add\(String\(role\.id\)\)/);
  assert.match(html, /function getCommunityCustomRoles/);
  assert.match(html, /getCommunityCustomRoles\(community,memberId\)\.some/);
});

test("custom role permissions participate in management permission gates", () => {
  assert.match(html, /const isAdmin=c=>[\s\S]*hasCommunityPermission\(c,permission\)/);
  assert.match(html, /const canManageCommunity=c=>[\s\S]*hasCommunityPermission\(c,'manageMembers'\)/);
});


test("community replies can jump to the referenced message when it is loaded", () => {
  assert.match(html, /function jumpToCommunityMessage\(messageId\)/);
  assert.match(html, /data-community-message-id/);
  assert.match(html, /返信元メッセージへ移動/);
});

test("community mentions are visually highlighted without interpreting message text as HTML", () => {
  assert.match(html, /function highlightCommunityMentions\(container,text\)/);
  assert.match(html, /document\.createTextNode\(value\.slice/);
  assert.match(html, /community-mention/);
});

test("community message reactions and reply metadata are rendered", () => {
  assert.match(html, /function appendCommunityReactions\(message,target,ch\)/);
  assert.match(html, /message\.reactions\|\|\{\}/);
  assert.match(html, /m\.replyTo\.id\)jumpToCommunityMessage/);
});


test("community reaction controls can show the names of reacting members", () => {
  assert.match(html, /C\.mem\.find\(member=>String\(member\.id\)===id\)/);
  assert.match(html, /community-reaction-users/);
  assert.match(html, /リアクションした人: /);
});

test("community history can be revealed in additional batches without discarding the current position", () => {
  assert.match(html, /communityMessageDisplayCount=100/);
  assert.match(html, /messages\.slice\(-communityMessageDisplayCount\)/);
  assert.match(html, /loadChMsgs\(\{preserveScroll:true\}\)/);
  assert.match(html, /過去のメッセージをさらに読み込む/);
});

test("direct-message history can be revealed in additional batches", () => {
  assert.match(html, /chatMessageDisplayCount=100/);
  assert.match(html, /filtered\.slice\(-chatMessageDisplayCount\)/);
  assert.match(html, /loadMsgs\(\{preserveScroll:true\}\)/);
});

test("opened community and direct-message conversations refresh periodically without replacing a stable scroll position", () => {
  assert.match(html, /async function pollActiveMessages\(\)/);
  assert.match(html, /await loadChMsgs\(\{silent:true\}\)/);
  assert.match(html, /await loadMsgs\(\{silent:true\}\)/);
  assert.match(html, /setInterval\(\(\)=>pollActiveMessages\(\),10000\)/);
  assert.match(html, /wasAtBottom/);
});

test("community mention notifications match the complete account handle", () => {
  assert.match(html, /function communityMessageMentionsMe\(text\)/);
  assert.match(html, /communityMessageMentionsMe\(message\.text\)/);
});


test("silent direct-message refresh replaces the old message DOM before rendering changed results", () => {
  assert.match(html, /if\(silent\)body\.innerHTML=''/);
  assert.match(html, /lastChatMessageSignature=chatSignature/);
});
