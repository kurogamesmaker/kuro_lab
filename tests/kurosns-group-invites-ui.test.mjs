import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");

test("group invitation inbox remains visible and can be opened", () => {
  assert.match(html, /id="groupinvites"/);
  assert.doesNotMatch(html, /#groupinvites\s*\{[^}]*display\s*:\s*none\s*!important/i);
  assert.match(html, /\$\('#groupinvites'\)\.onclick\s*=\s*async\s*\(\)\s*=>/);
  assert.match(html, /API\.groupInvites\(\)/);
  assert.match(html, /API\.respondGroupInvite\(invite\.id,'accept'\)/);
});
