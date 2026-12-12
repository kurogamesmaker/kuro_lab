import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBusinessOffer,
  normalizeBusinessPortfolio,
  calculateNpcMarketCycle,
  calculateAiBusinessMetrics,
  calculateNpcChurnPct
} from "../market-economy-d1.js";

function offer(overrides = {}) {
  return {
    id: "offer-a",
    name: "テスト商品",
    model: "goods",
    segment: "food",
    price: 180,
    unitCost: 80,
    fixedCost: 1000,
    capacity: 10000,
    quality: 3,
    churnPct: 5,
    active: true,
    ...overrides
  };
}

test("business offers reject invalid prices and normalize a bounded portfolio", () => {
  assert.equal(normalizeBusinessOffer(offer({ price: 0 })), null);
  const portfolio = normalizeBusinessPortfolio({ offers: [offer(), offer({ id: "offer-b" }), offer({ id: "bad", price: -1 })] });
  assert.equal(portfolio.offers.length, 2);
  assert.equal(portfolio.offers[0].price, 180);
  assert.equal(portfolio.offers[0].unitCost, calculateAiBusinessMetrics(offer()).unitCost);
  assert.equal(portfolio.offers[0].quality, calculateAiBusinessMetrics(offer()).quality);
});

test("one shared NPC food market is divided between competing companies", () => {
  const result = calculateNpcMarketCycle([
    { symbol: "KFA", business: { offers: [offer()] }, reputation: 50 },
    { symbol: "KFB", business: { offers: [offer({ id: "offer-b", name: "競合商品" })] }, reputation: 50 }
  ], "2026-12-12T00:00:00.000Z");
  assert.equal(result.population, 100000);
  assert.equal(result.companies.length, 2);
  assert.equal(result.companies.reduce((sum, company) => sum + company.sales, 0), 4200);
  assert.equal(result.companies[0].sales, 2100);
  assert.ok(result.companies[0].netProfit > 0);
});

test("company-set higher prices reduce demand in the same product market", () => {
  const low = calculateNpcMarketCycle([
    { symbol: "KFA", business: { offers: [offer()] }, reputation: 50 }
  ]);
  const high = calculateNpcMarketCycle([
    { symbol: "KFA", business: { offers: [offer({ price: 360 })] }, reputation: 50 }
  ]);
  assert.ok(high.companies[0].sales < low.companies[0].sales);
});

test("the offer supply limit caps the quantity sold", () => {
  const result = calculateNpcMarketCycle([
    { symbol: "KFA", business: { offers: [offer({ capacity: 25 })] }, reputation: 50 }
  ]);
  assert.equal(result.companies[0].sales, 25);
});

test("subscription customers accumulate and monthly revenue follows active contracts", () => {
  const subscription = offer({
    id: "cloud-plan",
    name: "クラウド月額プラン",
    model: "subscription",
    segment: "it",
    price: 1200,
    unitCost: 100,
    fixedCost: 5000,
    capacity: 10000,
    churnPct: 10
  });
  const first = calculateNpcMarketCycle([
    { symbol: "KIT", business: { offers: [subscription] }, reputation: 50 }
  ]);
  assert.equal(first.companies[0].newCustomers, 900);
  assert.equal(first.companies[0].activeCustomers, 900);
  const second = calculateNpcMarketCycle([
    { symbol: "KIT", business: { offers: first.companies[0].offers }, reputation: 50 }
  ]);
  const churned = Math.floor(900 * first.companies[0].offers[0].churnPct / 100);
  assert.equal(second.companies[0].activeCustomers, 900 - churned + 900);
  assert.equal(second.companies[0].revenue, (900 - churned + 900) * 1200);
});

test("inactive offers do not generate sales or company outcomes", () => {
  const result = calculateNpcMarketCycle([
    { symbol: "KFA", business: { offers: [offer({ active: false })] }, reputation: 50 }
  ]);
  assert.equal(result.companies.length, 0);
});

test("pausing a subscription cancels its aggregate NPC customers next cycle", () => {
  const result = calculateNpcMarketCycle([
    {
      symbol: "KIT",
      business: {
        offers: [offer({
          id: "paused-plan",
          model: "subscription",
          segment: "it",
          price: 1200,
          customers: 250,
          active: false,
          churnPct: 5,
          capacity: 10000
        })]
      },
      reputation: 50
    }
  ]);
  assert.equal(result.companies[0].newCustomers, 0);
  assert.equal(result.companies[0].activeCustomers, 0);
  assert.equal(result.companies[0].revenue, 0);
});

test("subscription market cannot exceed the virtual NPC population", () => {
  const result = calculateNpcMarketCycle([
    {
      symbol: "KIT",
      business: {
        offers: [offer({
          id: "full-market",
          model: "subscription",
          segment: "it",
          price: 1200,
          customers: 100000,
          churnPct: 0,
          capacity: 10000
        })]
      },
      reputation: 50
    }
  ]);
  assert.equal(result.companies[0].newCustomers, 0);
  assert.equal(result.companies[0].activeCustomers, 100000);
});

test("adding many offers does not multiply a company's share of the shared market", () => {
  const portfolio = Array.from({ length: 10 }, (_, index) => offer({
    id: "food-" + index,
    name: "食品 " + index
  }));
  const result = calculateNpcMarketCycle([
    { symbol: "KFA", business: { offers: portfolio }, reputation: 50 },
    { symbol: "KFB", business: { offers: [offer({ id: "single", name: "競合商品" })] }, reputation: 50 }
  ]);
  const aSales = result.companies.find(company => company.symbol === "KFA").sales;
  const bSales = result.companies.find(company => company.symbol === "KFB").sales;
  assert.equal(aSales, bSales);
});

test("AI automatically estimates unit cost and quality from model, industry and price", () => {
  const standard = calculateAiBusinessMetrics({ model: "goods", segment: "food", price: 180 });
  const premium = calculateAiBusinessMetrics({ model: "goods", segment: "food", price: 540 });
  assert.ok(standard.unitCost > 0);
  assert.ok(standard.unitCost < 180);
  assert.ok(premium.unitCost > standard.unitCost);
  assert.ok(premium.quality > standard.quality);
});

test("NPC churn rises with an expensive subscription and improves with quality and reputation", () => {
  const baseline = { model: "subscription", segment: "it", price: 1200, quality: 3 };
  const expensive = { ...baseline, price: 3000 };
  const premiumQuality = { ...expensive, quality: 5 };
  assert.ok(calculateNpcChurnPct(expensive, 50) > calculateNpcChurnPct(baseline, 50));
  assert.ok(calculateNpcChurnPct(premiumQuality, 90) < calculateNpcChurnPct(expensive, 50));
});
