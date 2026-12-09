import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../kuro-data-sync.js", import.meta.url), "utf8");

test("Supabase admin_users events are routed to the ADMIN D1 mirror", () => {
  assert.match(source, /"admin_users"\s*:\s*\[\s*"ADMIN"\s*\]/);
  const authorityStart = source.indexOf("const D1_AUTHORITATIVE_TARGETS");
  const authorityEnd = source.indexOf("const D1_AUTHORITATIVE_TABLES", authorityStart);
  assert.notEqual(authorityStart, -1);
  assert.notEqual(authorityEnd, -1);
  const d1OnlyTables = source.slice(authorityStart, authorityEnd);
  assert.doesNotMatch(d1OnlyTables, /admin_users/);
});

test("admin_users is not excluded by the D1-only write-authority skip list", () => {
  const alwaysStart = source.indexOf("const D1_ALWAYS_AUTHORITATIVE_TABLES");
  const alwaysEnd = source.indexOf("const D1_AUTHORITATIVE_TARGETS", alwaysStart);
  assert.notEqual(alwaysStart, -1);
  assert.notEqual(alwaysEnd, -1);
  assert.doesNotMatch(source.slice(alwaysStart, alwaysEnd), /admin_users/);
});
