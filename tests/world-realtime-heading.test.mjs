import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeWorldYaw, shortestWorldYawDelta } from "../world-realtime/heading.js";

const workerSource = readFileSync(new URL("../world-realtime/worker.js", import.meta.url), "utf8");
const pageSource = readFileSync(new URL("../world/index.html", import.meta.url), "utf8");

test("normalizes yaw values outside the signed PI range without clamping", () => {
  assert.ok(Math.abs(normalizeWorldYaw(5 * Math.PI / 2) - Math.PI / 2) < 1e-10);
  assert.ok(Math.abs(normalizeWorldYaw(-5 * Math.PI / 2) + Math.PI / 2) < 1e-10);
  assert.ok(Math.abs(Math.abs(normalizeWorldYaw(3 * Math.PI)) - Math.PI) < 1e-10);
});

test("rejects invalid heading values", () => {
  assert.equal(normalizeWorldYaw(Number.NaN), null);
  assert.equal(normalizeWorldYaw(Number.POSITIVE_INFINITY), null);
  assert.equal(normalizeWorldYaw("not-an-angle"), null);
});

test("uses the shortest turn across the PI boundary", () => {
  const degree = Math.PI / 180;
  assert.ok(Math.abs(shortestWorldYawDelta(179 * degree, -179 * degree) - 2 * degree) < 1e-10);
  assert.ok(Math.abs(shortestWorldYawDelta(-179 * degree, 179 * degree) + 2 * degree) < 1e-10);
});

test("realtime Worker normalizes rather than clamps incoming yaw", () => {
  assert.match(workerSource, /import\s*\{\s*normalizeWorldYaw\s*\}\s*from\s*["']\.\/heading\.js["']/);
  assert.match(workerSource, /const yaw = normalizeWorldYaw\(data\.yaw\)/);
  assert.match(workerSource, /player\.yaw = yaw;/);
  assert.doesNotMatch(workerSource, /player\.yaw\s*=\s*Math\.max\(-Math\.PI/);
});

test("browser sends and interpolates normalized yaw values", () => {
  assert.match(pageSource, /var r=normalizeWorldYaw\(hero\.rotation\.y\)/);
  assert.match(pageSource, /Math\.atan2\(Math\.sin\(r-worldLastSent\.r\),Math\.cos\(r-worldLastSent\.r\)\)/);
  assert.match(pageSource, /var rotationAlpha = 1 - Math\.exp\(-24 \* dt\)/);
  assert.match(pageSource, /avatar\.rotation\.y = normalizeWorldYaw\(avatar\.rotation\.y \+ delta\*rotationAlpha\)/);
});

test("remote avatars use the same yaw as the local avatar without a facing offset", () => {
  assert.match(pageSource, /var initialYaw = normalizeWorldYaw\(player\.yaw\)/);
  assert.match(pageSource, /if \(nextYaw !== null\) target\.yaw = nextYaw;/);
  assert.doesNotMatch(pageSource, /WORLD_REMOTE_YAW_OFFSET/);
});

test("remote avatars animate arms and legs from received movement speed", () => {
  assert.match(pageSource, /if \(sampleDistance > 0\.012 \|\| Math\.abs\(dy\) > 0\.025\)/);
  assert.match(pageSource, /target\.speed = Math\.min\(14, sampleDistance \/ sampleSeconds\)/);
  assert.match(pageSource, /var desiredBlend = speedRatio > 0\.06/);
  assert.match(pageSource, /animation\.armL\.rotation\.x = swing/);
  assert.match(pageSource, /animation\.legL\.rotation\.x = -swing/);
  assert.match(pageSource, /var sampleFresh = now - target\.updated < 260/);
});

test("remote position interpolation compensates for network delay without drifting at idle", () => {
  assert.match(pageSource, /target\.vx = target\.vx \* 0\.25 \+ rawVx \* 0\.75/);
  assert.match(pageSource, /var leadSeconds = Math\.min\(0\.075, ageSeconds \+ 0\.025\) \* predictionFade/);
  assert.match(pageSource, /var positionAlpha = 1 - Math\.exp\(-28 \* dt\)/);
  assert.match(pageSource, /target\.vx \*= 0\.12/);
  assert.match(pageSource, /if\(now-worldLastSend<55\) return;/);
});
