import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const server = fs.readFileSync(new URL("../test/server.js", import.meta.url), "utf8");

test("test SNS server defines the same four community roles as the client", () => {
  assert.match(server, /const ROLE = \{ owner: 4, admin: 3, moderator: 2, member: 1 \ };/);
});

test("moderator can access the management endpoints exposed by the test UI", () => {
  const expected = [
    /PATCH', \/\^\\\/communities\\\/\(\[\^\/\]\+\)\$\//,
    /POST', \/\^\\\/communities\\\/\(\[\^\/\]\+\)\\\/invite\$/,
    /DELETE', \/\^\\\/communities\\\/\(\[\^\/\]\+\)\\\/members\\\/\(\[\^\/\]\+\)\$/,
    /GET', \/\^\\\/communities\\\/\(\[\^\/\]\+\)\\\/bans\$/,
    /DELETE', \/\^\\\/communities\\\/\(\[\^\/\]\+\)\\\/bans\\\/\(\[\^\/\]\+\)\$/,
  ];
  for (const route of expected) {
    const line = server.split("\n").find((entry) => route.test(entry));
    assert.ok(line, `expected route not found: ${route}`);
    assert.match(line, /needRole\([^\n]*'moderator'/);
  }
  assert.match(server, /needRole\(me, c\.id, 'moderator'\)/);
  assert.match(server, /needRole\(me, ch\.cid, 'moderator'\)/);
});

test("moderator assignment is supported while ownership transfer stays owner-only", () => {
  assert.match(server, /\['admin', 'moderator', 'member', 'owner'\]\.includes\(role\)/);
  assert.match(server, /if \(actor\.role !== 'owner'\) throw E\(403, 'オーナーだけが所有権を譲渡できます'\)/);
  assert.match(server, /if \(ROLE\[role\] > ROLE\[actor\.role\]\) throw E\(403/);
});

test("moderators can moderate messages, but cannot delete peer or higher-ranked members", () => {
  assert.match(server, /ROLE\[mm\.role\] >= 2/);
  assert.match(server, /if \(ROLE\[t\.role\] >= ROLE\[mm\.role\]\) throw E\(403/);
});
