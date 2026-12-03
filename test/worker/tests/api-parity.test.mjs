import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const read=path=>readFile(resolve(root,path),"utf8");
const methodNames=source=>[...source.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g)].map(m=>m[1]);

test("every LocalAPI method has a RemoteAPI adapter",async()=>{
 const html=await read("../kuro-sns.html");
 const local=html.slice(html.indexOf("const LocalAPI="),html.indexOf("/* ---------- RemoteAPI (REST)"));
 const remote=html.slice(html.indexOf("const RemoteAPI="),html.indexOf("const CHAT_PREFS_KEY"));
 const missing=[...new Set(methodNames(local))].filter(name=>!methodNames(remote).includes(name)).sort();
 const inventory=JSON.parse(await read("api-parity.json"));
 assert.deepEqual(missing,inventory.missingRemoteMethods);
 assert.equal(missing.length,0);
});

test("Worker includes the server-side feature handlers",async()=>{
 const source=await read("src/index.ts");
 for(const handler of ["handlePosts","handlePostReaction","handleStories","handleFollow","handleNotifications","handleUsers","handleRelationships","handleCommunities","handleChannels","handleConversations","handleTrends","handlePasswordChange"]) {
  assert.ok(source.includes("function "+handler),"missing handler "+handler);
 }
});

test("Worker explicitly reports semantic parity as incomplete",async()=>{
 const source=await read("src/index.ts");
 const inventory=JSON.parse(await read("api-parity.json"));
 assert.match(source,/fullUiParity:false/);
 assert.ok(inventory.remainingServerBehaviorGaps.length>0);
});

test("local mode remains enabled until remote integration tests pass",async()=>{
 const html=await read("../kuro-sns.html");
 assert.match(html,/const REMOTE_API_ENABLED = false/);
 assert.match(html,/const LocalAPI=/);
 assert.match(html,/const RemoteAPI=/);
});
