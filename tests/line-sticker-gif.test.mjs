import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const studio = read("../shop-studio/index.html");
const pc = read("../kurosns/index.html");
const mobile = read("../kurosns/mobile/index.html");
const siteWorker = read("../worker.js");
const snsWorker = read("../cloudflare/kuro-sns-api/worker.js");
const migration = read("../supabase/migrations/20261208000000_allow_gif_line_stickers.sql");

test("LINE Studio accepts GIF files for sticker packs", () => {
  assert.match(studio, /id="lineStickerFiles"[^>]*accept="image\/jpeg,image\/png,image\/webp,image\/gif"/);
  assert.match(studio, /GIFはアニメーションを保ったまま追加します/);
});

test("GIF upload is permitted only in the sticker asset folder", () => {
  assert.match(studio, /const stickerAsset=String\(folder\|\|"\+"?\)\.split\("\/"\)\[0\]==="stickers"/);
  assert.match(studio, /stickerAsset\?\["image\/gif"\]:\[\]/);
  assert.match(studio, /"image\/gif":"gif"/);
  assert.match(studio, /contentType:mime/);
});

test("GIFs bypass canvas cropping and retain their original animated file", () => {
  const start = studio.indexOf("function lineStickerCropNext(){");
  const end = studio.indexOf("\nfunction lineStickerCropStart", start);
  assert.ok(start >= 0 && end > start, "GIF import handler must exist");
  const handler = studio.slice(start, end);
  assert.match(handler, /fileMime==="image\/gif"\|\|\/\\\.gif\$\/i\.test/);
  assert.match(handler, /new File\(\[file\],file\.name\|\|"sticker\.gif",\{type:"image\/gif"\}\)/);
  assert.match(handler, /previewUrl:URL\.createObjectURL\(gifFile\),originalFile:gifFile/);
  assert.match(handler, /lineStickerCropNext\(\);return/);
});

test("LINE Studio uploads the original GIF instead of a canvas-converted PNG", () => {
  const start = studio.indexOf("async function lineStickerSave(){");
  const end = studio.indexOf("\n$(" + '"lineStudioButton"' + ")", start);
  assert.ok(start >= 0 && end > start, "sticker save handler must exist");
  const save = studio.slice(start, end);
  assert.match(save, /if\(item\.originalFile\)\{[\s\S]*?uploadImage\(item\.originalFile,"stickers"\+?\/?\+lineStickerEditingId\)/);
  assert.match(save, /else if\(item\.cropBlob\)/);
});

test("PC and mobile chat render sticker assets through an image element that preserves GIF animation", () => {
  for (const [label, html] of [["PC", pc], ["mobile", mobile]]) {
    assert.match(html, /const image=h\("img","kuro-message-sticker"\);image\.src=source/ , label);
    assert.match(html, /kuroStickerImageSource\(sticker\.imageUrl\)/, label);
  }
});

test("Cloudflare storage relay serves GIF assets with the GIF MIME type", () => {
  assert.match(siteWorker, /gif:\s*"image\/gif"/);
  assert.match(siteWorker, /headers\.set\("Content-Type",liveContentType\)/);
  assert.match(snsWorker, /stickerAssetGatewayUrl\(sticker\?\.imageUrl\)/);
});

test("Supabase bucket migration allows GIF without changing the existing 5 MB cap", () => {
  assert.match(migration, /'image\/gif'/);
  assert.match(migration, /WHERE id = 'kuro-store-assets'/);
});
