import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  calculateCompanyCycle,
  calculateCompanyMarketImpact
} from "../market-ai-companies-d1.js";

const baseProfile = {
  cash: 100000,
  revenue: 24000,
  expenses: 18000,
  net_profit: 6000,
  cumulative_revenue: 0,
  cumulative_expenses: 0,
  reputation: 50,
  research_points: 0
};

test("unchanged fundamentals do not move the company quote", () => {
  const cycle = {
    revenue: 24000,
    netProfit: 6000,
    reputation: 50,
    researchPoints: 0
  };
  assert.equal(calculateCompanyMarketImpact(baseProfile, cycle), 0);
});

test("improving revenue and profit increase the company valuation", () => {
  const cycle = {
    revenue: 26000,
    netProfit: 9000,
    reputation: 51,
    researchPoints: 1
  };
  assert.ok(calculateCompanyMarketImpact(baseProfile, cycle) > 0);
});

test("worsening revenue and profit decrease the company valuation", () => {
  const cycle = {
    revenue: 22000,
    netProfit: -1000,
    reputation: 50,
    researchPoints: 0
  };
  assert.ok(calculateCompanyMarketImpact(baseProfile, cycle) < 0);
});

test("a single AI management cycle cannot move the quote by more than four percent", () => {
  const cycle = {
    revenue: 1e12,
    netProfit: 1e12,
    reputation: 100,
    researchPoints: 100
  };
  assert.ok(Math.abs(calculateCompanyMarketImpact(baseProfile, cycle)) <= 0.04);
});

test("a hold cycle does not change fundamentals or the quote", () => {
  const cycle = calculateCompanyCycle(baseProfile, { action: "hold", budgetKco: 0 });
  assert.equal(cycle.revenue, baseProfile.revenue);
  assert.equal(cycle.netProfit, baseProfile.net_profit);
  assert.equal(calculateCompanyMarketImpact(baseProfile, cycle), 0);
});

test("the company portal marks AI financial entries as simulations", () => {
  const html = readFileSync(new URL("../market/company.html", import.meta.url), "utf8");
  assert.match(html, /AI経営シミュレーション/);
  assert.match(html, /現実の企業実績ではありません/);
  assert.doesNotMatch(html, /\\\$\\{ai\?/);
});
