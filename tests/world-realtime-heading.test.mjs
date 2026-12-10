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
  assert.match(pageSource, /var rotationAlpha = 1 - Math\.exp\(-48 \* dt\)/);
  assert.match(pageSource, /avatar\.rotation\.y = normalizeWorldYaw\(avatar\.rotation\.y \+ delta\*rotationAlpha\)/);
});

test("remote avatars apply the visual facing correction at spawn and during updates", () => {
  assert.ok(pageSource.includes("function remoteDisplayYaw(value)"));
  assert.ok(pageSource.includes("normalizeWorldYaw(angle + Math.PI)"));
  assert.ok(pageSource.includes("var initialYaw = remoteDisplayYaw(player.yaw)"));
  assert.ok(pageSource.includes("var nextYaw = remoteDisplayYaw(player.yaw)"));
  assert.ok(pageSource.includes("if (nextYaw !== null) target.yaw = nextYaw;"));
});;

test("remote avatars animate arms and legs from received movement speed", () => {
  assert.match(pageSource, /if \(sampleDistance > 0\.012 \|\| Math\.abs\(dy\) > 0\.025\)/);
  assert.match(pageSource, /target\.speed = Math\.min\(14, sampleDistance \/ sampleSeconds\)/);
  assert.match(pageSource, /var desiredBlend = speedRatio > 0\.06/);
  assert.match(pageSource, /animation\.armL\.rotation\.x = swing/);
  assert.match(pageSource, /animation\.legL\.rotation\.x = -swing/);
  assert.match(pageSource, /var sampleFresh = now - target\.updated < 260/);
});

test("remote positions follow authoritative coordinates without predictive overshoot", () => {
  assert.match(pageSource, /var aimX = target\.x, aimY = target\.y, aimZ = target\.z/);
  assert.match(pageSource, /var positionAlpha = 1 - Math\.exp\(-52 \* dt\)/);
  assert.doesNotMatch(pageSource, /var leadSeconds =/);
  assert.match(pageSource, /target\.vx \*= 0\.12/);
  assert.match(pageSource, /if\(now-worldLastSend<55\) return;/);
});

test("remote scale interpolation does not abort the walk-animation frame", () => {
  assert.match(pageSource, /var scaleAlpha = 1 - Math\.exp\(-20 \* dt\)/);
  assert.match(pageSource, /var scale = avatar\.scale\.x \+ \(target\.scale-avatar\.scale\.x\)\*scaleAlpha/);
  assert.doesNotMatch(pageSource, /target\.scale-avatar\.scale\.x\)\*alpha/);
  assert.match(pageSource, /animation\.armL\.rotation\.x = swing/);
  assert.match(pageSource, /animation\.legL\.rotation\.x = -swing/);
});
