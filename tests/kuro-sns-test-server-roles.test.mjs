import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const server = fs.readFileSync(new URL("../test/server.js", import.meta.url), "utf8");
const routeContext = (marker) => {
  const start = server.indexOf(marker);
  assert.notEqual(start, -1, `route marker missing: ${marker}`);
  return server.slice(start, start + 600);
};

test("test SNS server defines the four community roles in descending order", () => {
  assert.ok(server.includes("const ROLE = { owner: 4, admin: 3, moderator: 2, member: 1 };"));
});

test("moderator can use community settings, invites, member moderation and ban management", () => {
  for (const marker of [
    "R('PATCH', /^\\/communities",
    "R('POST', /^\\/communities",
    "R('DELETE', /^\\/communities",
    "R('GET', /^\\/communities",
  ]) {
    const context = routeContext(marker);
    if (marker.includes("PATCH") || marker.includes("POST") || marker.includes("DELETE") || marker.includes("GET")) {
      assert.ok(context.includes("'moderator'"), `moderator permission missing near ${marker}`);
    }
  }
  assert.ok(server.includes("needRole(me, c.id, 'moderator')"));
  assert.ok(server.includes("needRole(me, ch.cid, 'moderator')"));
});

test("moderator role assignment is supported and ownership transfer remains owner-only", () => {
  assert.ok(server.includes("['admin', 'moderator', 'member', 'owner'].includes(role)"));
  assert.ok(server.includes("if (actor.role !== 'owner') throw E(403, 'オーナーだけが所有権を譲渡できます')"));
  assert.ok(server.includes("if (ROLE[role] > ROLE[actor.role]) throw E(403"));
});

test("moderators can moderate messages and cannot remove peers or higher-ranked members", () => {
  assert.ok(server.includes("ROLE[mm.role] >= 2"));
  assert.ok(server.includes("if (ROLE[t.role] >= ROLE[mm.role]) throw E(403"));
});
