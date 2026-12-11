import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../market/company.html", import.meta.url), "utf8");
const worker = readFileSync(new URL("../kuro-market-d1.js", import.meta.url), "utf8");

function functionSource(source, name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} exists`);
  assert.notEqual(end, -1, `${nextName} exists after ${name}`);
  return source.slice(start, end);
}

function workerFunction(name, nextName) {
  const start = worker.indexOf(`function ${name}(`);
  const end = worker.indexOf(`async function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} exists in Worker`);
  assert.notEqual(end, -1, `${nextName} exists after ${name}`);
  return worker.slice(start, end);
}

test("company page inline JavaScript parses", () => {
  const scripts = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1])
    .filter(source => source.trim());
  assert.ok(scripts.length > 0, "inline scripts exist");
  scripts.forEach((source, index) => {
    assert.doesNotThrow(() => new vm.Script(source, { filename: `company-inline-${index}.js` }));
  });
});

test("company information and policy fields have independent save actions", () => {
  for (const id of ["i_legal", "i_ceo", "i_found", "i_hq", "i_sec", "i_url", "i_biz"]) {
    assert.match(html, new RegExp(id + ":\\["));
  }
  for (const id of ["p_vis", "p_mid", "p_ret", "p_div", "p_pay"]) {
    assert.match(html, new RegExp(id + ":\\["));
  }
  assert.match(functionSource(html, "saveInfoField", "savePolicyField"), /k\.info\[key\]=value/);
  assert.match(functionSource(html, "savePolicyField", "saveInfo"), /k\.policy\[key\]=value/);
});

test("company Worker validates only company core fields that actually changed", () => {
  const source = workerFunction("validateCompanyState", "handleKuroMarketCompanyRequest");
  assert.match(source, /!equalValue\(before\?\.n, after\?\.n\)/);
  assert.match(source, /!equalValue\(before\?\.sec, after\?\.sec\)/);
  assert.match(source, /!equalValue\(before\?\.sh, after\?\.sh\)/);

  const sandbox = {
    equalValue: (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
  };
  vm.runInNewContext(`${source}; this.validateCompanyState = validateCompanyState;`, sandbox);
  const current = {
    cos: [{ s: "AB", n: "", sec: "", sh: 0 }],
    corp: { AB: {
      cash: 0, treasury: 0, auth: 0,
      info: { emp: 0 }, policy: { payout: 0 }, fin: [], ir: [], log: []
    } },
    fx: [], news: [], newsArticles: [], newsSettings: {}, notice: null,
    halt: false, peg: { c: "USD", n: 1 }, fxUpdatedAt: 0
  };
  const next = structuredClone(current);
  next.corp.AB.info.ceo = "新しい代表者";
  assert.doesNotThrow(() => sandbox.validateCompanyState(next, current, "AB"));
});

test("company Worker still rejects an invalid company-sector change", () => {
  const source = workerFunction("validateCompanyState", "handleKuroMarketCompanyRequest");
  const sandbox = {
    equalValue: (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
  };
  vm.runInNewContext(`${source}; this.validateCompanyState = validateCompanyState;`, sandbox);
  const current = {
    cos: [{ s: "AB", n: "Company", sec: "Technology", sh: 1000 }],
    corp: { AB: {
      cash: 0, treasury: 0, auth: 1000,
      info: { emp: 0 }, policy: { payout: 0 }, fin: [], ir: [], log: []
    } },
    fx: [], news: [], newsArticles: [], newsSettings: {}, notice: null,
    halt: false, peg: { c: "USD", n: 1 }, fxUpdatedAt: 0
  };
  const next = structuredClone(current);
  next.cos[0].sec = "";
  assert.throws(() => sandbox.validateCompanyState(next, current, "AB"), /変更後の業種/);
});

test("company saves merge only own company data and preserve market-wide settings", () => {
  const source = workerFunction("mergeCompanyScopedState", "handleKuroMarketCompanyRequest");
  const sandbox = {};
  vm.runInNewContext(`${source}; this.mergeCompanyScopedState = mergeCompanyScopedState;`, sandbox);
  const current = {
    cos: [
      { s: "AB", n: "Old", sec: "Tech", sh: 1000, p: 20 },
      { s: "CD", n: "Other", sec: "Finance", sh: 2000, p: 30 }
    ],
    corp: { AB: { info: { emp: 5 }, policy: { vision: "old" } }, CD: { info: { emp: 9 } } },
    fx: [{ pair: "USDJPY", rate: 150 }],
    news: [["today", "market-wide news"]],
    newsSettings: { enabled: true },
    halt: false,
    priceHistory: { AB: [1, 2] }
  };
  const submitted = structuredClone(current);
  submitted.cos[0].n = "New";
  submitted.cos[0].sec = "New sector";
  submitted.cos[0].sh = 1200;
  submitted.cos[1].n = "Tampered";
  submitted.fx = [];
  submitted.news = [];
  submitted.newsSettings = {};
  submitted.halt = true;
  submitted.corp.AB.info.emp = 12;
  submitted.corp.AB.policy.vision = "new";
  submitted.corp.CD.info.emp = 999;
  const merged = sandbox.mergeCompanyScopedState(submitted, current, "AB");
  assert.equal(merged.cos[0].n, "New");
  assert.equal(merged.cos[0].sec, "New sector");
  assert.equal(merged.cos[0].sh, 1200);
  assert.equal(merged.cos[1].n, "Other");
  assert.equal(merged.corp.AB.info.emp, 12);
  assert.equal(merged.corp.AB.policy.vision, "new");
  assert.equal(merged.corp.CD.info.emp, 9);
  assert.deepEqual(merged.fx, current.fx);
  assert.deepEqual(merged.news, current.news);
  assert.deepEqual(merged.newsSettings, current.newsSettings);
  assert.equal(merged.halt, false);
  assert.deepEqual(merged.priceHistory, current.priceHistory);
});
