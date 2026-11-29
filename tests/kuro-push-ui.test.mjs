import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const pages = ["sns/pc/index.html", "sns/mobile/index.html"];

for (const page of pages) {
  test(`${page} exposes working per-device push controls`, () => {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");

    for (const id of [
      "kuroPushStatus",
      "kuroPushEnableButton",
      "kuroPushTestButton",
      "kuroPushDisableButton"
    ]) {
      assert.match(html, new RegExp(`id=["']${id}["']`), `missing ${id}`);
    }

    assert.match(html, /この端末で通知をオンにする/);
    assert.match(html, /登録端末へテスト通知/);
    assert.match(html, /この端末の通知をオフにする/);
    assert.match(html, /function refreshKuroPushStatus\(/);
    assert.match(html, /function disableKuroPushNotifications\(/);
    assert.match(html, /function testKuroPushNotification\(/);
    assert.match(html, /await Promise\.all\(\[loadNotifications\(\), refreshKuroPushStatus\(\)\]\)/);
    assert.doesNotMatch(html, /スマホ通知をオンにする/);

    // Compile every classic inline script without executing browser-dependent code.
    const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let compiled = 0;
    for (const match of html.matchAll(scriptPattern)) {
      const attributes = match[1] || "";
      const source = match[2] || "";
      if (/\bsrc\s*=/.test(attributes)) continue;
      if (/\btype\s*=\s*["']application\/ld\+json["']/i.test(attributes)) continue;
      if (!source.trim()) continue;
      new vm.Script(source, { filename: page });
      compiled += 1;
    }
    assert.ok(compiled > 0, "expected inline scripts to be syntax-checked");
  });
}
