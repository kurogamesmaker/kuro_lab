import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const robots = readFileSync(new URL("../robots.txt", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");

test("homepage title identifies KURO Lab and the Japanese brand name", () => {
  assert.match(home, /<title>KURO Lab（クロラボ）公式サイト｜ゲーム・SNS・Web検索<\\/title>/);
});

test("homepage has a descriptive search snippet and canonical URL", () => {
  assert.match(home, /<meta name="description" content="KURO Lab（クロラボ）は、無料ブラウザゲーム/);
  assert.match(home, /<link rel="canonical" href="https:\\/\\/kurolab\\.cc\\.cd\\/">/);
  assert.match(home, /<meta name="robots" content="index,follow">/);
});

test("homepage structured data identifies the website, organization and homepage", () => {
  const blocks = [...home.matchAll(/<script type="application\\/ld\\+json">([\\s\\S]*?)<\\/script>/gi)];
  assert.ok(blocks.length > 0, "JSON-LD schema is missing");
  const data = JSON.parse(blocks[0][1]);
  assert.ok(data["@graph"].some((node) => node["@type"] === "WebSite" && node.alternateName.includes("クロラボ")));
  assert.ok(data["@graph"].some((node) => node["@type"] === "Organization" && node.alternateName === "クロラボ"));
  assert.ok(data["@graph"].some((node) => node["@type"] === "WebPage" && node.url === "https://kurolab.cc.cd/"));
});

test("homepage describes and links to the core KURO services", () => {
  assert.ok(home.includes("KURO Labで使えるサービス"));
  for (const href of ["/games/", "/kurosns/", "/chat/", "/search/"]) {
    assert.ok(home.includes(`href="${href}"`), `missing service link: ${href}`);
  }
});

test("robots.txt and sitemap expose the public homepage to crawlers", () => {
  assert.match(robots, /User-agent: \\*/);
  assert.match(robots, /Allow: \\//);
  assert.match(robots, /Sitemap: https:\\/\\/kurolab\\.cc\\.cd\\/sitemap\\.xml/);
  assert.match(sitemap, /<loc>https:\\/\\/kurolab\\.cc\\.cd\\/<\\/loc>/);
});
