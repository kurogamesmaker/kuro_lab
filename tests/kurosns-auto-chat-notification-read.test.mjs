import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");
const helperStart = html.indexOf("const chatNotificationReadJobs=new Map();");
const helperEnd = html.indexOf("let notificationLoadRequestId=0;", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "shared chat notification reader must exist");
const helperSource = html.slice(helperStart, helperEnd);

function createReader({ kind, id, communityId = null, notifications, active = true }) {
  const readIds = [];
  let notificationFetches = 0;
  let badgeUpdates = 0;
  const context = vm.createContext({
    API: {
      notifs: async () => {
        notificationFetches += 1;
        return notifications;
      },
      readNotif: async notificationId => {
        readIds.push(String(notificationId));
      }
    },
    badgeDataReady: false,
    badgeUpdatedAt: 0,
    badgeNotificationCache: [],
    notificationItemsById: new Map(),
    updateLocalBadges: () => {
      badgeUpdates += 1;
    },
    conv: { id, group: kind === "group" },
    C: { chid: id },
    $: selector => ({
      classList: {
        contains: value => {
          if (selector === "#view-community") return value === "active" && kind === "community" && active;
          if (selector === "#view-chat") return active && (value === "active" || value === "convopen");
          return false;
        }
      }
    }),
    console: { warn() {} }
  });
  vm.runInContext(helperSource, context);
  return {
    read: () => context.markChatNotificationsRead({ kind, id, communityId }),
    readIds,
    get notificationFetches() { return notificationFetches; },
    get badgeUpdates() { return badgeUpdates; }
  };
}

test("opening a direct conversation reads only its own unread message notifications", async () => {
  const reader = createReader({
    kind: "direct",
    id: "dm-current",
    notifications: [
      { id: "dm-current-notice", read: false, notification_details: JSON.stringify({ conversation_id: "dm-current" }) },
      { id: "dm-other-notice", read: false, notification_details: { conversation_id: "dm-other" } },
      { id: "dm-already-read", read: true, notification_details: { conversation_id: "dm-current" } }
    ]
  });

  assert.equal(await reader.read(), 1);
  assert.deepEqual(reader.readIds, ["dm-current-notice"]);
  assert.equal(reader.notificationFetches, 1);
});

test("opening a group conversation reads notifications linked to that group only", async () => {
  const reader = createReader({
    kind: "group",
    id: "group-current",
    notifications: [
      { id: "group-current-notice", read: false, group_id: "group-current", message_id: "message-1" },
      { id: "group-other-notice", read: false, group_id: "group-other", message_id: "message-2" }
    ]
  });

  assert.equal(await reader.read(), 1);
  assert.deepEqual(reader.readIds, ["group-current-notice"]);
});

test("opening a community channel does not read notifications from sibling channels", async () => {
  const reader = createReader({
    kind: "community",
    id: "channel-current",
    communityId: "community-1",
    notifications: [
      { id: "channel-current-notice", read: false, notification_details: { channel_id: "channel-current", community_id: "community-1", message_id: "message-1" } },
      { id: "channel-other-notice", read: false, notification_details: { channel_id: "channel-other", community_id: "community-1", message_id: "message-2" } },
      { id: "community-linked-notice", read: false, notification_details: { community_id: "community-1", message_id: "message-3" } }
    ]
  });

  assert.equal(await reader.read(), 2);
  assert.deepEqual(reader.readIds.sort(), ["channel-current-notice", "community-linked-notice"]);
});

test("background or non-open conversations do not mark notifications read", async () => {
  const reader = createReader({
    kind: "direct",
    id: "dm-current",
    active: false,
    notifications: [{ id: "dm-notice", read: false, conversation_id: "dm-current" }]
  });

  assert.equal(await reader.read(), 0);
  assert.deepEqual(reader.readIds, []);
  assert.equal(reader.notificationFetches, 0);
});

test("individual notification reads fall back to the supported ID-targeted batch endpoint", () => {
  assert.match(
    html,
    /readNotif:async id=>\{\s*const noticeId=String\(id\);\s*try\{return await R\('POST','\/notifications\/\/[^']*'/
  );
  assert.match(html, /R\('POST','\/notifications\/read',\{ids:\[noticeId\]\}\)/);
});
