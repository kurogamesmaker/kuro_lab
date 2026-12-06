import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");

test("community member role IDs resolve to the server role definition", () => {
  assert.match(html, /function resolveCommunityRole\(member,communityId=C\.cid\)/);
  assert.match(html, /String\(role\.id\)===String\(roleId\)/);
  assert.match(html, /function hydrateCommunityMembers\(members,communityId\)/);
});

test("community messages render the role badge beside the author's name", () => {
  assert.match(html, /communityRoleBadge:communityRoleBadgeData\(sender\|\|message\)/);
  const renderer = html.slice(html.indexOf("function msgEl(m,ch){"), html.indexOf("const communityMessageSeenIds"));
  assert.match(renderer, /if\(m\.communityRoleBadge\)appendCommunityRoleBadge\(nm,m\.communityRoleBadge,'community-role-badge'\)/);
  assert.ok(renderer.indexOf("community-role-badge") < renderer.indexOf("formatMessageDateTime(m.ts)"));
});

test("community member list shows the same custom role badge and configured color", () => {
  assert.match(html, /appendCommunityRoleBadge\(b,roleBadge,'rtag community-role-tag'\)/);
  assert.match(html, /communityRoleCache\.set\(key,roles\)/);
  assert.match(html, /community-role-tag\{background:color-mix/);
});

test("community role changes are reflected during active chat synchronization", () => {
  assert.match(html, /refreshRoles=force\|\|now-\(communityRoleSyncAt\.get\(roleKey\)\|\|0\)>=30000/);
  assert.match(html, /communityMessagesCache=communityMessagesCache\.map\(normalizeCommunityMessage\)/);
  assert.match(html, /message\.communityRoleBadge&&message\.communityRoleBadge\.color/);
});

test("role colors are validated before being applied to badges", () => {
  assert.match(html, /\^#\[0-9a-f\]\{6\}\$/i);
  assert.match(html, /badge\.style\.setProperty\('--community-role-color',data\.color\)/);
});

test("community admins can assign ordinary and custom roles but do not see forbidden admin assignments", () => {
  const settingsStart = html.indexOf("const isOwner=c.role==='owner',canManageRoles");
  const memberEditorStart = html.indexOf("async function renderMembers()", settingsStart);
  const memberEditorEnd = html.indexOf("function renderInvites()", memberEditorStart);
  const editor = html.slice(memberEditorStart, memberEditorEnd);
  assert.ok(settingsStart >= 0 && memberEditorStart > settingsStart && memberEditorEnd > memberEditorStart);
  assert.match(html, /canManageRoles=isOwner\|\|c\.role==='admin'/);
  assert.match(editor, /const actorIsAdmin=c\.role==='admin'/);
  assert.match(editor, /role\.name!=='owner'&&\(!actorIsAdmin\|\|role\.name!=='admin'\)/);
  assert.match(editor, /const targetIsAdmin=member\.role==='admin'\|\|!!\(currentRole&&currentRole\.name==='admin'\)/);
  assert.match(editor, /const canAssignRole=canManageRoles&&String\(member\.id\)!==String\(ME\.id\)&&member\.role!=='owner'&&!\(actorIsAdmin&&targetIsAdmin\)/);
  assert.match(editor, /await API\.setRole\(c\.id,member\.id,select\.value\)/);
});
