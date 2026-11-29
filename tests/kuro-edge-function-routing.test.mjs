import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");

test("Worker security gates call the existing D1 handler in-process", () => {
  const worker = read("worker.js");
  assert.match(worker, /async function runKuroD1SecurityGate\(/);
  assert.match(worker, /return handleKuroD1SecurityGate\(gateRequest, env\)/);
  assert.match(worker, /runKuroD1SecurityGate\(\s*clientRequest,\s*env,\s*authorization,\s*protectedTool/s);
  assert.match(worker, /runKuroD1SecurityGate\(\s*request,\s*env,\s*authorization,\s*"admin"/s);
  assert.doesNotMatch(worker, /fetch\(SUPABASE_URL\s*\+\s*["']\/functions\/v1\/kuro-security-gate/);
});

test("economy authorization invokes the D1 security gate handler without an Edge Function hop", () => {
  const economy = read("kuro-economy-d1.js");
  assert.match(economy, /import \{ handleKuroD1SecurityGate \} from ["']\.\/kuro-security-d1\.js["']/);
  assert.match(economy, /handleKuroD1SecurityGate\(gateRequest, env\)/);
  assert.doesNotMatch(economy, /\/functions\/v1\/kuro-security-gate/);
});

test("retired Pro and Secret Edge Function stubs are no longer exposed through the main relay", () => {
  const worker = read("worker.js");
  assert.doesNotMatch(worker, /["']\/functions\/v1\/pro-access["']/);
  assert.doesNotMatch(worker, /["']\/functions\/v1\/kurogames-secret["']/);
  assert.match(worker, /["']\/functions\/v1\/username-auth["']/);
  assert.match(worker, /["']\/functions\/v1\/send-chat-push["']/);
});
