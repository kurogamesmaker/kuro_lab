import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");

test("community notifications default to replies and mentions only", () => {
  assert.match(html, /notificationMode:'mentions',channelNotifications:\{\},desktopNotifications:false/);
  assert.match(html, /\['mentions','返信・メンションのみ'\],\['none','通知しない'\]/);
});

test("legacy all-message preferences are migrated to replies and mentions", () => {
  assert.match(html, /settings\.notificationMode=settings\.notificationMode==='none'\?'none':'mentions'/);
  assert.match(html, /value==='none'\?'none':'mentions'/);
});

test("desktop notifications ignore ordinary messages and allow replies or mentions", () => {
  const start = html.indexOf("function notifyCommunityMessageUpdates");
  const end = html.indexOf("async function loadChMsgs", start);
  const fn = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(fn, /communityMessageMentionsMe\(message\.text\)/);
  assert.match(fn, /message\.replyTo&&message\.replyTo\.id/);
  assert.match(fn, /if\(!mentionsMe&&!isReply\)return/);
  assert.match(fn, /mode!=='none'/);
});

test("realtime community messages are checked for notifications immediately", () => {
  const start = html.indexOf("function appendRealtimeCommunityMessage");
  const end = html.indexOf("function handleRealtimeEvent", start);
  const fn = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(fn, /notifyCommunityMessageUpdates\(\[incoming\],cur\(\),ch,true\)/);
});

test("community mention matching supports the current account handle and everyone", () => {
  assert.match(html, /function communityMessageMentionsMe\(text\)/);
  assert.ok(html.includes("const value=String(text||'').toLowerCase();if(/(^|\\s)@everyone(?=\\s|$)/i.test(value))return true;"));
  assert.ok(html.includes("const mention='@'+String(ME.handle).toLowerCase();"));
});
