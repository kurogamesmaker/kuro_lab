import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");

test("community invitations send selected handles to the member-invites API", () => {
  assert.match(html, /inviteCommunityMembers:\(id,handles,message=''\)=>R\('POST','\/communities\/'\+id\+'\/member-invites',\{handles,message\}\)/);
  assert.match(html, /const handles=picker\.getHandles\(\);if\(!handles\.length\)return toast\('招待するユーザーを選んでください'\)/);
  assert.match(html, /API\.inviteCommunityMembers\(c\.id,handles,note\.value\.trim\(\)\)/);
  assert.doesNotMatch(html, /API\.inviteCommunityMembers\(c\.id,userIds,/);
});

test("community invite failures display returned server-side reasons", () => {
  assert.match(html, /failureReasons=\[\.\.\.new Set\(\(result\.failed\|\|\[\]\)\.map\(item=>String\(item&&item\.reason\|\|''\)\)/);
});
