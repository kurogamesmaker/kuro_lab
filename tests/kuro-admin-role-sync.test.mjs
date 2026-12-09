import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ensureProfilesMirrorSchema } from "../kuro-data-sync.js";

const source = fs.readFileSync(new URL("../kuro-data-sync.js", import.meta.url), "utf8");

test("Supabase admin_users events are routed to the ADMIN D1 mirror", () => {
  assert.match(source, /"admin_users"\s*:\s*\[\s*"ADMIN"\s*,?\s*\]/);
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


test("all D1 destinations receive the profile schema preflight before sync", () => {
  assert.match(source, /for \(const db of Object\.values\(databases\)\)\s*\{\s*await ensureProfilesMirrorSchema\(db\);/);
});

test("ADMIN D1 profile mirror adds missing Supabase social columns idempotently", async () => {
  const columns = new Set(["id", "username", "display_name", "bio", "avatar_url", "created_at", "updated_at", "official_follow_initialized", "kuro_id"]);
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: Array.from(columns, name => ({ name })) }),
        run: async () => {
          statements.push(sql);
          const match = sql.match(/ADD COLUMN ([a-z_]+)/i);
          if (!match) throw new Error("unexpected DDL");
          columns.add(match[1]);
          return { success: true };
        }
      };
    }
  };
  await ensureProfilesMirrorSchema(db);
  await ensureProfilesMirrorSchema(db);
  assert.equal(columns.has("website"), true);
  assert.equal(columns.has("social_links"), true);
  assert.equal(statements.length, 2);
});
