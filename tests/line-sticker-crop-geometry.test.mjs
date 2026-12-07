import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../shop-studio/index.html", import.meta.url), "utf8");

function loadInlineFunction(name, nextName) {
  const start = html.indexOf(`function ${name}(`);
  const end = nextName.startsWith("const ") ? html.indexOf(nextName, start) : html.indexOf(`function ${nextName}(`, start);
  assert.notEqual(start, -1, `${name} must exist in the studio page`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  const context = {};
  vm.runInNewContext(html.slice(start, end) + `;globalThis.__loaded = ${name};`, context);
  return context.__loaded;
}

const hitHandle = loadInlineFunction("lineStickerCropHitHandle", "lineStickerCropResizeRect");
const resizeRect = loadInlineFunction("lineStickerCropResizeRect", "const lineStickerCropCanvas=");
const plain = value => JSON.parse(JSON.stringify(value));

test("left/right touch targets are detected along the side edges", () => {
  const rect = { x: 60, y: 40, w: 100, h: 80 };
  assert.equal(hitHandle(82, 80, rect, 1, 1), "l");
  assert.equal(hitHandle(138, 80, rect, 1, 1), "r");
});

test("dragging the right edge changes width while keeping the left edge fixed", () => {
  const result = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "r", 28, 0, 240, 180));
  assert.deepEqual({ x: result.x, w: result.w, y: result.y, h: result.h }, { x: 60, w: 128, y: 40, h: 80 });
});

test("dragging the left edge changes width while keeping the right edge fixed", () => {
  const result = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "l", -28, 0, 240, 180));
  assert.deepEqual({ x: result.x, w: result.w }, { x: 32, w: 128 });
  assert.equal(result.x + result.w, 160);
});

test("corner dragging can change width and height independently", () => {
  const result = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "br", 20, 15, 240, 180));
  assert.deepEqual({ w: result.w, h: result.h }, { w: 120, h: 95 });
});

test("side dragging respects canvas bounds and minimum crop size", () => {
  const atRightEdge = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "r", 100, 0, 180, 180));
  assert.equal(atRightEdge.x + atRightEdge.w, 180);
  const minimum = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "r", -200, 0, 240, 180));
  assert.equal(minimum.w, 24);
});

test("drag tracking is attached to window and uses independent X/Y scales", () => {
  assert.ok(html.includes("const scaleX=canvas.width/cssWidth,scaleY=canvas.height/cssHeight"));
  assert.ok(html.includes('window.addEventListener("pointermove"'));
  assert.ok(html.includes('window.addEventListener("pointerup"'));
});
