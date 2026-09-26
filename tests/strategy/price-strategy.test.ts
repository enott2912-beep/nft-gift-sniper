import { describe, it, expect } from "vitest";
import { evaluatePriceStrategy } from "../../src/strategy/price-strategy.js";
import type { Rule } from "../../src/db/schema/index.js";

describe("Strategy: evaluatePriceStrategy", () => {
  const baseRule: Rule = {
    id: 1,
    giftId: "test-gift",
    modelName: null,
    backdropName: null,
    patternName: null,
    maxPriceStars: 1000,
    minDiscountPercent: 20, // 20%
    minExpectedProfit: 100, // 100 stars
    minMarginPercent: 15, // 15%
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it("should return BUY when all criteria are satisfied", () => {
    // Floor = 1000, Listing = 600, Net Floor (80% seller share) = 800
    // discount = (1000 - 600)/1000 = 40% >= 20%
    // profit = 800 - 600 = 200 >= 100
    // margin = (200 / 600) * 100 = 33.33% >= 15%
    // price = 600 <= 1000
    const decision = evaluatePriceStrategy(600, 1000, 800, 1000, baseRule);

    expect(decision.action).toBe("BUY");
    expect(decision.skipReasons).toHaveLength(0);
    expect(decision.matchedRule).toBe(baseRule);
    expect(decision.analysis.listingPrice).toBe(600);
    expect(decision.analysis.floorPrice).toBe(1000);
    expect(decision.analysis.netFloorPrice).toBe(800);
    expect(decision.analysis.discountFromFloorPercent).toBe(40);
    expect(decision.analysis.expectedProfit).toBe(200);
    expect(decision.analysis.expectedMarginPercent).toBeCloseTo(33.33, 1);
  });

  it("should return SKIP if price exceeds maxPriceStars", () => {
    const decision = evaluatePriceStrategy(1200, 2000, 1600, 2000, baseRule);

    expect(decision.action).toBe("SKIP");
    expect(decision.skipReasons).toContain(
      "Price 1200⭐ > max 1000⭐",
    );
  });

  it("should return SKIP if price >= floorPrice (no discount)", () => {
    const decision = evaluatePriceStrategy(1000, 1000, 800, 1000, baseRule);

    expect(decision.action).toBe("SKIP");
    expect(decision.skipReasons).toContain(
      "Price 1000⭐ >= floor 1000⭐ (no discount)",
    );
  });

  it("should return SKIP if discount is below minDiscountPercent", () => {
    // Floor = 1000, Listing = 850 (discount = 15% < 20%)
    const decision = evaluatePriceStrategy(850, 1000, 800, 1000, baseRule);

    expect(decision.action).toBe("SKIP");
    expect(decision.skipReasons.some((r) => r.includes("Discount 15.0% < min 20%"))).toBe(true);
  });

  it("should return SKIP if profit is below minExpectedProfit", () => {
    // Floor = 500, Listing = 350, Net Floor = 400
    // discount = (500 - 350)/500 = 30% >= 20%
    // profit = 400 - 350 = 50 < 100
    const decision = evaluatePriceStrategy(350, 500, 400, 500, baseRule);

    expect(decision.action).toBe("SKIP");
    expect(decision.skipReasons.some((r) => r.includes("Profit 50⭐ < min 100⭐"))).toBe(true);
  });

  it("should return SKIP if margin is below minMarginPercent", () => {
    const ruleWithHighMargin: Rule = {
      ...baseRule,
      minMarginPercent: 50,
    };
    // profit = 200, price = 600, margin = 33.3% < 50%
    const decision = evaluatePriceStrategy(600, 1000, 800, 1000, ruleWithHighMargin);

    expect(decision.action).toBe("SKIP");
    expect(decision.skipReasons.some((r) => r.includes("Margin 33.3% < min 50%"))).toBe(true);
  });

  it("should handle optional rule fields when null", () => {
    const lenientRule: Rule = {
      ...baseRule,
      minDiscountPercent: null,
      minExpectedProfit: null,
      minMarginPercent: null,
    };

    const decision = evaluatePriceStrategy(700, 1000, 800, 1000, lenientRule);
    expect(decision.action).toBe("BUY");
    expect(decision.skipReasons).toHaveLength(0);
  });

  it("should handle listingPrice of 0 safely", () => {
    const decision = evaluatePriceStrategy(0, 1000, 800, 1000, baseRule);
    expect(decision.analysis.expectedMarginPercent).toBe(0);
  });
});
