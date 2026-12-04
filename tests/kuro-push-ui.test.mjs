import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const rootHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const portalEnhancements = readFileSync(new URL("../portal-enhancements.js", import.meta.url), "utf8");
const serviceWorker = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

test("KURO Lab static SNS link stays public and enhanced navigation opens the test app", () => {
  assert.match(rootHtml, /href="https:\/\/kurosns\.cc\.cd\//);
  assert.match(portalEnhancements, /href: "https:\/\/kurolab\.cc\.cd\/test\/kuro-sns\//);
  assert.doesNotMatch(rootHtml, /href=["']\/sns\//);
  assert.doesNotMatch(portalEnhancements, /href: ["']\/sns\//);
});

test("legacy KURO SNS frontend is removed from KURO Lab", () => {
  for (const page of [
    "sns/index.html",
    "sns/pc/index.html",
    "sns/pc/sns.css",
    "sns/mobile/index.html",
    "sns/mobile/sns.css"
  ]) {
    assert.equal(existsSync(new URL(`../${page}`, import.meta.url)), false, `legacy file still exists: ${page}`);
  }
});

test("KURO SNS notification clicks open the test environment", () => {
  assert.match(serviceWorker, /payload\.url \|\| 'https:\/\/kurolab\.cc\.cd\/test\/kuro-sns\//);
  assert.match(serviceWorker, /const fallback = new URL\('https:\/\/kurolab\.cc\.cd\/test\/kuro-sns\/'\)/);
});
