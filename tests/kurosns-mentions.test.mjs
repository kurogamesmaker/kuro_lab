import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");
const clients = [
  ["PC", read("kurosns/index.html")],
  ["mobile", read("kurosns/mobile/index.html")]
];
const worker = read("cloudflare/kuro-sns-api/worker.js");

for (const [label, html] of clients) {
  test(label + " chat and community composers provide scoped @ mention suggestions", () => {
    assert.match(html, /function updateKuroMentionPicker\(input\)/);
    assert.match(html, /loadKuroMentionPeople\(input\)/);
    assert.match(html, /normalizeKuroMentionPeople\(C&&C\.mem\)/);
    assert.match(html, /API\.groupInfo\(targetId\)/);
    assert.match(html, /\$\('#msg'\)\.addEventListener\('input',\(\)=>void updateKuroMentionPicker\(\$\('#msg'\)\)\)/);
    assert.match(html, /\$\('#cinput'\)\.addEventListener\('input',\(\)=>\{updateCommunityComposer\(\);void updateKuroMentionPicker\(\$\('#cinput'\)\)\}\)/);
    assert.match(html, /handleKuroMentionKeydown/);
    assert.match(html, /@everyone/);
  });

  test(label + " chat and community messages render mentions as profile links", () => {
    assert.match(html, /function appendChatText\(target,text,query\)/);
    assert.match(html, /@\(\?:everyone\|\[A-Za-z0-9_\]\{3,24\}\)/);
    assert.match(html, /function highlightCommunityMentions\(container,text\)/);
    assert.match(html, /openUser\(handle\)/);
  });
}

test("direct-message mentions notify only participants in that conversation", () => {
  assert.match(worker, /notifyMentions\(env,u,messageText,\{conversationId:x\[1\],messageId:mid,direct:true\},\[\],recipients\.map\(recipient=>recipient\.user_id\)\)/);
});

test("group and community mentions keep their existing participant-scoped notifications", () => {
  assert.match(worker, /notifyMentions\(env,u,messageText,\{conversationId:x\[1\],group:true,messageId:mid\},\[\],notificationRecipientIds\)/);
  assert.match(worker, /notifyMentions\(env,u,messageText,\{communityId:member\.community_id,channelId,messageId:mid\},\[\],notificationRecipientIds\)/);
});

test("@everyone is reserved for group and community contexts", () => {
  assert.match(worker, /if\(!extra\.direct&&\/\(\^\|\\s\)@everyone/);
});
