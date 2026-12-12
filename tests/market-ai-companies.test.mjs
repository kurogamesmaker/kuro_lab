import test from "node:test";
import assert from "node:assert/strict";
import { calculateCompanyCycle, normalizeCompanyPlan } from "../market-ai-companies-d1.js";

test("AI company plan clamps investment to 5% of cash and 5000 KCO", () => {
  const plan = normalizeCompanyPlan({
    action: "expansion", budgetKco: 999999, rationale: "拡大",
    headline: "AI経営シミュレーション：拡大", summary: "投資を行います。"
  }, 20000);
  assert.equal(plan.budgetKco, 1000);
});

test("AI company cycle simulates operating results without changing listed shares or stock quote", () => {
  const profile = { cash: 100000, revenue: 24000, expenses: 18000, cumulative_revenue: 0, cumulative_expenses: 0, reputation: 50, research_points: 0 };
  const plan = normalizeCompanyPlan({ action: "marketing", budgetKco: 1000 }, profile.cash);
  const result = calculateCompanyCycle(profile, plan, "2026-12-12T00:00:00.000Z");
  assert.equal(result.budgetKco, 1000);
  assert.equal(result.revenue, 24840);
  assert.equal(result.expenses, 19180);
  assert.equal(result.netProfit, 5660);
  assert.equal(result.cash, 105660);
  assert.equal(result.reputation, 51);
  assert.equal(result.decidedAt, "2026-12-12T00:00:00.000Z");
});

test("hold and efficiency actions cannot spend an AI-selected budget", () => {
  const hold = normalizeCompanyPlan({ action: "hold", budgetKco: 5000 }, 100000);
  const efficiency = normalizeCompanyPlan({ action: "efficiency", budgetKco: 5000 }, 100000);
  assert.equal(hold.budgetKco, 0);
  assert.equal(efficiency.budgetKco, 0);
});

test("unknown AI actions fall back to a safe hold plan", () => {
  const plan = normalizeCompanyPlan({ action: "execute_external_transfer", budgetKco: 5000 }, 100000);
  assert.equal(plan.action, "hold");
  assert.equal(plan.budgetKco, 0);
});
