import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const clients=[
  ["PC",fs.readFileSync(path.join(root,"kurosns","index.html"),"utf8")],
  ["mobile",fs.readFileSync(path.join(root,"kurosns","mobile","index.html"),"utf8")]
];

for(const [label,html] of clients){
  test(label+" like button serializes writes, rolls back errors, and syncs cached copies",()=>{
    assert.match(html,/function syncPostLikeState\(postId,liked,likes\)/);
    assert.match(html,/postCache\.get\(id\)/);
    assert.match(html,/feedViewCache\.forEach\(entry=>/);
    assert.match(html,/article\.querySelector\('\.act\.like'\)/);
    const start=html.indexOf("if\(kind==='repost'\)");
    const end=html.indexOf("ac.appendChild(btn\('share'",start);
    assert.ok(start>=0&&end>start,"post engagement handlers must exist");
    const handlers=html.slice(start,end);
    assert.match(handlers,/if\(x\.disabled\)return/);
    assert.match(handlers,/x\.disabled=true/);
    assert.match(handlers,/await API\.react\(p\.id,'like',next\)/);
    assert.match(handlers,/result\.liked/);
    assert.match(handlers,/result\.likes\?\?result\.like_count/);
    assert.match(handlers,/syncPostLikeState\(p\.id,on,n\)/);
    assert.match(handlers,/apply\(previousOn,previousCount\)/);
    assert.match(handlers,/finally\{x\.disabled=false\}/);
  });
}
