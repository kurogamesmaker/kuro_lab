import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../market/company.html", import.meta.url), "utf8");

function functionSource(name, nextName) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} exists`);
  assert.notEqual(end, -1, `${nextName} exists after ${name}`);
  return html.slice(start, end);
}

test("company page inline JavaScript parses", () => {
  const scripts = [...html.matchAll(/<script\\b(?![^>]*\\bsrc\\s*=)[^>]*>([\\s\\S]*?)<\\/script>/gi)]
    .map(match => match[1])
    .filter(source => source.trim());
  assert.ok(scripts.length > 0, "inline scripts exist");
  scripts.forEach((source, index) => {
    assert.doesNotThrow(() => new vm.Script(source, { filename: `company-inline-${index}.js` }));
  });
});

test("company information save only applies changed fields", () => {
  const source = functionSource("saveInfo", "adjEmp");
  assert.match(source, /const patch=\{\}/);
  assert.match(source, /Object\.assign\(k\.info,patch\)/);
  assert.match(source, /if\(sectorChanged\)cc\.sec=sector/);
  assert.doesNotMatch(source, /Object\.assign\(k\.info,v\)/);
});

test("policy save keeps the existing payout when its input is blank", () => {
  const source = functionSource("savePolicy", "raise");
  assert.match(source, /if\(payRaw!==''\)/);
  assert.match(source, /Object\.assign\(k\.policy,patch\)/);
  assert.doesNotMatch(source, /Object\.assign\(k\.policy,v/);
});
