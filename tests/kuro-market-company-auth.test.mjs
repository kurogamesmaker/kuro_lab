import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../kuro-market-company-auth-d1.js", import.meta.url), "utf8");

test("company password PBKDF2 stays within the Cloudflare Workers Web Crypto limit", () => {
  const match = source.match(/const PASSWORD_ITERATIONS\s*=\s*(\d+)\s*;/);
  assert.ok(match, "PASSWORD_ITERATIONS must be explicitly configured");
  assert.ok(Number(match[1]) <= 100000, "Cloudflare Workers supports at most 100,000 PBKDF2 iterations");
});
