import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../market/company.html", import.meta.url), "utf8");
const marketHtml = readFileSync(new URL("../market/index.html", import.meta.url), "utf8");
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

test("changing the formal company name also updates the market listing name", () => {
  const source = functionSource(html, "saveInfoField", "savePolicyField");
  assert.match(source, /if\(key==='legal'\)co\.n=value/);
  assert.match(worker, /n: submittedCompany\.n/);
  assert.match(marketHtml, /S\.cos\.map\(c=>sp\([^\n]*c\.n/);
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
  assert.equal(JSON.stringify(merged.fx), JSON.stringify(current.fx));
  assert.equal(JSON.stringify(merged.news), JSON.stringify(current.news));
  assert.equal(JSON.stringify(merged.newsSettings), JSON.stringify(current.newsSettings));
  assert.equal(merged.halt, false);
  assert.equal(JSON.stringify(merged.priceHistory), JSON.stringify(current.priceHistory));
});

test("market page inline JavaScript parses and lists issued shares and market capitalization", () => {
  const scripts = [...marketHtml.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1])
    .filter(source => source.trim());
  assert.ok(scripts.length > 0, "market inline scripts exist");
  scripts.forEach((source, index) => {
    assert.doesNotThrow(() => new vm.Script(source, { filename: `market-inline-${index}.js` }));
  });
  assert.ok(marketHtml.includes("<th>発行済株式数</th>"));
  assert.ok(marketHtml.includes("<th>時価総額</th>"));
  assert.ok(marketHtml.includes("f(shares,0)+' 株'"));
});

test("company share issuance updates the market listing data and news", () => {
  const start = worker.indexOf("function applyCompanyShareIssue(");
  const end = worker.indexOf("function mergeCompanyScopedState(", start + 1);
  assert.notEqual(start, -1, "share-issue helper exists");
  assert.notEqual(end, -1, "company merge helper follows share-issue helper");
  const source = worker.slice(start, end);
  const sandbox = {};
  vm.runInNewContext(`${source}; this.applyCompanyShareIssue = applyCompanyShareIssue;`, sandbox);
  const state = {
    cos: [{ s: "AB", n: "Alpha", p: 25, sh: 1000 }],
    corp: { AB: { cash: 500, auth: 5000, treasury: 10, log: [] } },
    news: [["本日", "既存ニュース"]]
  };
  const result = sandbox.applyCompanyShareIssue(state, "AB", 2000, 30, "2026/12/11 19:00");
  assert.equal(result.previousShares, 1000);
  assert.equal(result.issuedShares, 3000);
  assert.equal(result.proceeds, 60000);
  assert.equal(state.cos[0].sh, 3000);
  assert.equal(state.cos[0].p, 25, "issue price does not force a market quote change");
  assert.equal(state.corp.AB.cash, 60500);
  assert.equal(state.corp.AB.treasury, 10);
  assert.match(state.news[0][1], /新株 2,000 株/);
  assert.match(state.corp.AB.log[0].a, /新株発行/);
  assert.equal(state.cos[0].p * state.cos[0].sh, 75000, "market capitalization recalculates from live price and issued shares");
  const unpriced = {
    cos: [{ s: "CD", n: "NewCo", p: null, o: null, op: null, h: null, l: null, sh: 0 }],
    corp: { CD: { cash: 0, auth: 10000, log: [] } },
    news: []
  };
  sandbox.applyCompanyShareIssue(unpriced, "CD", 1000, 12.5, "2026/12/11 19:10");
  for (const key of ["p", "o", "op", "h", "l"]) assert.equal(unpriced.cos[0][key], 12.5, key + " initializes from the issue price");
  assert.throws(
    () => sandbox.applyCompanyShareIssue(state, "AB", 3000, 30, "test"),
    error => error.status === 400
  );
});

test("company share issue form calls the atomic market API", () => {
  const source = functionSource(html, "raise", "buyback");
  assert.match(source, /action:'issue'/);
  assert.match(source, /quantity:q,price:pr/);
  assert.match(source, /市場へ反映済み/);
});

test("share issuance uses a version-guarded server update", () => {
  const start = worker.indexOf('if (body.action === "issue") {');
  const end = worker.indexOf('if (body.action === "save") {', start + 1);
  assert.notEqual(start, -1, "share issue API route exists");
  assert.notEqual(end, -1, "company save route follows share issue route");
  const source = worker.slice(start, end);
  assert.ok(source.includes('body.action === "issue"'));
  assert.match(source, /AND version=\? AND config_version=\?/);
  assert.match(source, /company_share_issue/);
});

test("legacy listings recover missing opening quote from their existing market quote", () => {
  const start = worker.indexOf("function initCompany(");
  const end = worker.indexOf("function defaultMarketState(", start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const source = worker.slice(start, end);
  const sandbox = {};
  vm.runInNewContext(`${source}; this.initCompany = initCompany;`, sandbox);
  const repaired = sandbox.initCompany({ s: "AB", p: 42.5, o: null, op: null, h: null, l: null, sh: 5000 });
  assert.equal(repaired.p, 42.5);
  assert.equal(repaired.o, 42.5);
  assert.equal(repaired.op, 42.5);
  assert.equal(repaired.h, 42.5);
  assert.equal(repaired.l, 42.5);
  assert.equal(repaired.sh, 5000);
  const noPrice = sandbox.initCompany({ s: "CD", p: null, o: null, sh: 5000 });
  assert.equal(noPrice.p, null, "do not invent an initial price");
  assert.equal(noPrice.o, null, "do not invent a reference price");
});
