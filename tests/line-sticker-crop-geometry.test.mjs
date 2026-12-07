import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../shop-studio/index.html", import.meta.url), "utf8");

function loadInlineFunction(name, nextName) {
  const start = html.indexOf(`function ${name}(`);
  const end = nextName.startsWith("const ")
    ? html.indexOf(nextName, start)
    : html.indexOf(`function ${nextName}(`, start);
  assert.notEqual(start, -1, `${name} must exist in the studio page`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  const context = {};
  vm.runInNewContext(html.slice(start, end) + `;globalThis.__loaded = ${name};`, context);
  return context.__loaded;
}

const resizeRect = loadInlineFunction("lineStickerCropResizeRect", "const lineStickerCropCanvas=");
const plain = value => JSON.parse(JSON.stringify(value));

const pointerStart = html.indexOf("function lineStickerCropPointerPoint(event){");
const pointerEnd = html.indexOf('$("lineStickerDraft").addEventListener("click"', pointerStart);
assert.ok(pointerStart >= 0 && pointerEnd > pointerStart, "pointer handler block must be present");
const pointerSource = html.slice(pointerStart, pointerEnd);


test("right edge drag changes width while keeping left edge fixed", () => {
  const result = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "r", 28, 0, 240, 180));
  assert.deepEqual({ x: result.x, w: result.w, y: result.y, h: result.h }, { x: 60, w: 128, y: 40, h: 80 });
});

test("left edge drag changes width while keeping right edge fixed", () => {
  const result = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "l", -28, 0, 240, 180));
  assert.deepEqual({ x: result.x, w: result.w }, { x: 32, w: 128 });
  assert.equal(result.x + result.w, 160);
});

test("top and bottom edges change height independently", () => {
  const top = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "t", -10, -20, 240, 180));
  const bottom = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "b", 0, 25, 240, 180));
  assert.deepEqual({ y: top.y, h: top.h }, { y: 20, h: 100 });
  assert.deepEqual({ y: bottom.y, h: bottom.h }, { y: 40, h: 105 });
});

test("corner drag changes width and height independently", () => {
  const result = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "br", 20, 15, 240, 180));
  assert.deepEqual({ w: result.w, h: result.h }, { w: 120, h: 95 });
});

test("resizing respects canvas bounds and minimum crop size", () => {
  const atRightEdge = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "r", 100, 0, 180, 180));
  assert.equal(atRightEdge.x + atRightEdge.w, 180);
  const minimum = plain(resizeRect({ x: 60, y: 40, w: 100, h: 80 }, "r", -200, 0, 240, 180));
  assert.equal(minimum.w, 24);
});

test("eight DOM crop handles receive pointer events directly", () => {
  assert.match(html, /id="lineStickerCropStage"/);
  assert.match(html, /id="lineStickerCropSelection"/);
  for (const handle of ["tl", "tr", "bl", "br", "t", "b", "l", "r"]) {
    assert.ok(html.includes(`data-crop-handle="${handle}"`), `missing ${handle} handle`);
  }
  assert.match(html, /lineStickerCropSelection\.addEventListener\("pointerdown"/);
  assert.match(html, /lineStickerCropStage\.setPointerCapture\(event\.pointerId\)/);
});

test("right-edge drag runs through pointerdown, pointermove and pointerup", () => {
  const events = {};
  const canvas = { width: 400, height: 320 };
  const stage = {
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 200, height: 160 }),
    setPointerCapture: () => {},
    addEventListener: (name, callback) => { events[`stage:${name}`] = callback; }
  };
  const selection = {
    addEventListener: (name, callback) => { events[`selection:${name}`] = callback; }
  };
  const elements = {
    lineStickerCropCanvas: canvas,
    lineStickerCropStage: stage,
    lineStickerCropSelection: selection
  };
  const context = {
    $: id => elements[id],
    window: { addEventListener: (name, callback) => { events[`window:${name}`] = callback; } },
    lineStickerCropImage: {},
    lineStickerCropPointer: null,
    lineStickerCropRect: { x: 60, y: 40, w: 100, h: 80 },
    lineStickerCropSyncOutputSize: () => {},
    lineStickerCropDraw: () => {},
    lineStickerCropClampRect: rect => rect,
    Math
  };
  vm.runInNewContext(pointerSource, context);
  events["selection:pointerdown"]({
    button: 0,
    pointerId: 13,
    clientX: 180,
    clientY: 90,
    target: { closest: () => ({ getAttribute: () => "r" }) },
    preventDefault: () => {}
  });
  assert.equal(context.lineStickerCropPointer.handle, "r");
  events["window:pointermove"]({
    pointerId: 13,
    clientX: 190,
    clientY: 90,
    preventDefault: () => {}
  });
  assert.equal(context.lineStickerCropRect.x, 60);
  assert.equal(context.lineStickerCropRect.w, 120);
  assert.equal(context.lineStickerCropRect.h, 80);
  events["window:pointerup"]({ pointerId: 13 });
  assert.equal(context.lineStickerCropPointer, null);
});

test("pointer coordinates scale from the displayed stage bounds", () => {
  assert.match(html, /const stage=\$\("lineStickerCropStage"\),canvas=\$\("lineStickerCropCanvas"\),box=stage\.getBoundingClientRect\(\)/);
  assert.match(html, /const scaleX=canvas\.width\/box\.width,scaleY=canvas\.height\/box\.height/);
  assert.match(html, /window\.addEventListener\("pointermove"/);
  assert.match(html, /window\.addEventListener\("pointerup"/);
});

test("mobile media rules do not override the stage-sized canvas dimensions", () => {
  assert.doesNotMatch(html, /@media\(max-width:560px\)[^}]*\}[^}]*#lineStickerCropCanvas\{width:auto/);
  assert.match(html, /\.line-sticker-crop-stage\{max-width:100%\}#lineStickerCropCanvas\{width:100%;height:100%;max-width:none;max-height:none\}/);
});

test("stage preserves the image aspect ratio and handles have 36px touch targets", () => {
  assert.match(html, /stage\.style\.width=width\+"px";stage\.style\.height=\(width\/ratio\)\+"px"/);
  assert.match(html, /#lineStickerCropCanvas\{[^}]*pointer-events:none/);
  assert.match(html, /\.line-sticker-crop-handle\.edge\{width:36px;height:36px/);
});
