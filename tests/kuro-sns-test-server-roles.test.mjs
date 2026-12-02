import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const server = fs.readFileSync(new URL("../test/server.js", import.meta.url), "utf8");

test("test SNS server defines the four community roles in descending order", () => {
  assert.ok(server.includes("const ROLE = { owner: 4, admin: 3, moderator: 2, member: 1 };"));
});

test("moderator can use all management endpoints exposed by the test UI", () => {
  const required = [
    "const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'moderator'), b = await json(ctx);",
    "const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'moderator'); c.invite = code();",
    "const me = auth(ctx), [c, mm] = needRole(me, ctx.params[0], 'moderator'), t = mem(c.id, ctx.params[1]);",
    "const me = auth(ctx); needRole(me, ctx.params[0], 'moderator');",
    "const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'moderator'); limit('chan:' + me.id, 30, 36e5);",
    "const me = auth(ctx), ch = chOf(ctx.params[0]); needRole(me, ch.cid, 'moderator');",
  ];
  for (const fragment of required) assert.ok(server.includes(fragment), `missing permission contract: ${fragment}`);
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
