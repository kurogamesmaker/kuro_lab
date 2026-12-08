import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=relative=>fs.readFileSync(path.join(root,relative),"utf8");
const api=read("cloudflare/kuro-sns-api/worker.js");
const clients=[
  ["PC",read("kurosns/index.html")],
  ["mobile",read("kurosns/mobile/index.html")]
];

test("saved feed reads only the current user's bookmarked top-level posts",()=>{
  const start=api.indexOf('if(tab==="saved"){');
  const end=api.indexOf('}else if(tag){',start);
  assert.ok(start>=0&&end>start,"saved feed branch must exist before the general feed query");
  const branch=api.slice(start,end);
  assert.match(branch,/INNER JOIN post_bookmarks b ON b\.post_id=p\.id/);
  assert.match(branch,/b\.user_id=\?/);
  assert.match(branch,/p\.parent_id IS NULL/);
  assert.match(branch,/ORDER BY b\.created_at DESC/);
  assert.match(branch,/LIMIT \? OFFSET \?/);
  assert.match(branch,/visibleRows\.push\(row\)/);
});

test("saved feed still returns each post's saved state from the authenticated viewer's bookmark row",()=>{
  assert.match(api,/SELECT 1 FROM post_bookmarks WHERE user_id=\? AND post_id=\?/);
  assert.match(api,/items\.push\(\{[^\n]*saved,/);
});

test("bookmark endpoint stores and removes bookmarks idempotently",()=>{
  const start=api.indexOf('}else{\n   if(m==="PUT")await run(stmt(env.DB_POSTS,"INSERT OR IGNORE INTO post_bookmarks');
  assert.ok(start>=0,"bookmark route must write to D1");
  const end=api.indexOf('\n  }\n  return json({ok:true});',start);
  assert.ok(end>start,"bookmark route must finish normally");
  const branch=api.slice(start,end);
  assert.match(branch,/INSERT OR IGNORE INTO post_bookmarks/);
  assert.match(branch,/DELETE FROM post_bookmarks WHERE user_id=\? AND post_id=\?/);
});

for(const [label,html] of clients){
  test(label+" save button rolls back on API failure and synchronizes saved-feed cache",()=>{
    assert.match(html,/function syncSavedPostState\(postId,saved,post\)/);
    assert.match(html,/isSavedTab&&saved&&!found/);
    assert.match(html,/if\(isSavedTab&&!saved\)return false/);
    assert.match(html,/await API\.react\(p\.id,'save',v\)/);
    assert.match(html,/catch\(error\)\{\s*on=previous;p\.saved=previous/);
    assert.match(html,/x\.disabled=true/);
  });
}
