import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");
const mobileHtml = fs.readFileSync(path.join(root, "kurosns", "mobile", "index.html"), "utf8");
const worker = fs.readFileSync(path.join(root, "cloudflare", "kuro-sns-api", "worker.js"), "utf8");

test("community invitations send all selected profile IDs to the member-invites API", () => {
  assert.match(html, /inviteCommunityMembers:\(id,userIds,handles,message=''\)=>R\('POST','\/communities\/'\+id\+'\/member-invites',\{userIds,handles,message\}\)/);
  assert.match(html, /const selectedUsers=picker\.getSelected\(\)\.filter\(user=>user&&user\.id\)/);
  assert.match(html, /const userIds=\[\.\.\.new Set\(selectedUsers\.map\(user=>String\(user\.id\|\|''\)\)\.filter\(Boolean\)\)\]/);
  assert.match(html, /API\.inviteCommunityMembers\(c\.id,userIds,handles,note\.value\.trim\(\)\)/);
  assert.match(html, /if\(userIds\.length>50\)return toast\('一度に招待できるのは50人までです/);
  assert.match(html, /const handles=\[\.\.\.new Set\(selectedUsers\.map\(user=>String\(user\.handle\|\|''\)/);
});

test("community member-invites API validates multiple IDs as one batch", () => {
  assert.match(worker, /rawIds=Array\.isArray\(b\.userIds\)\?b\.userIds\.slice\(0,50\):\[\]/);
  assert.match(worker, /getSupabaseProfiles\(env,u\._accessToken,validIds\)/);
  assert.match(worker, /rawHandles=Array\.isArray\(b\.handles\)\?b\.handles\.slice\(0,50\):\[\]/);
  assert.match(worker, /resolveUserId\(env,handle,u\._accessToken\)/);
  assert.match(worker, /for\(const target of targets\)/);
});

test("community invite failures display returned server-side reasons", () => {
  assert.match(html, /failureReasons=\[\.\.\.new Set\(\(result\.failed\|\|\[\]\)\.map\(item=>String\(item&&item\.reason\|\|''\)\)/);
});

test("mobile community invitations send selected IDs and handles using the same API contract", () => {
  assert.match(mobileHtml, /inviteCommunityMembers:\\(id,userIds,handles,message=''\\)=>R\\('POST','\\/communities\\/'\\+id\\+'\\/member-invites',\\{userIds,handles,message\\}\\)/);
  assert.match(mobileHtml, /const selectedUsers=picker\\.getSelected\\(\\)\\.filter\\(user=>user&&user\\.id\\)/);
  assert.match(mobileHtml, /API\\.inviteCommunityMembers\\(c\\.id,userIds,handles,note\\.value\\.trim\\(\\)\\)/);
  assert.match(mobileHtml, /const selectedCount=userIds\\.length/);
});
