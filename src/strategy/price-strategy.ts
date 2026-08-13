import type { Rule } from "../db/schema/index.js";

export type PriceAnalysis = {
  listingPrice: number;
  floorPrice: number;
  netFloorPrice: number;
  fairValueStars: number;
  discountFromFloorPercent: number;
  expectedProfit: number;
  expectedMarginPercent: number;
};

export type StrategyDecision = {
  action: "BUY" | "SKIP";
  analysis: PriceAnalysis;
  matchedRule: Rule | null;
  skipReasons: string[];
};

export function evaluatePriceStrategy(
  listingPrice: number,
  floorPrice: number,
  netFloorPrice: number,
  fairValueStars: number,
  rule: Rule,
): StrategyDecision {
  const discountFromFloorPercent =
    ((floorPrice - listingPrice) / floorPrice) * 100;

  const expectedProfit = netFloorPrice - listingPrice;

  const expectedMarginPercent =
    listingPrice > 0 ? (expectedProfit / listingPrice) * 100 : 0;

  const analysis: PriceAnalysis = {
    listingPrice,
    floorPrice,
    netFloorPrice,
    fairValueStars,
    discountFromFloorPercent,
    expectedProfit,
    expectedMarginPercent,
  };

  const skipReasons: string[] = [];

  if (listingPrice > rule.maxPriceStars) {
    skipReasons.push(
      `Price ${listingPrice}⭐ > max ${rule.maxPriceStars}⭐`,
    );
  }

  if (discountFromFloorPercent <= 0) {
    skipReasons.push(
      `Price ${listingPrice}⭐ >= floor ${floorPrice}⭐ (no discount)`,
    );
  }

  if (
    rule.minDiscountPercent !== null &&
    discountFromFloorPercent < rule.minDiscountPercent
  ) {
    skipReasons.push(
      `Discount ${discountFromFloorPercent.toFixed(1)}% < min ${rule.minDiscountPercent}%`,
    );
  }

  if (
    rule.minExpectedProfit !== null &&
    expectedProfit < rule.minExpectedProfit
  ) {
    skipReasons.push(
      `Profit ${expectedProfit.toFixed(0)}⭐ < min ${rule.minExpectedProfit}⭐`,
    );
  }

  if (
    rule.minMarginPercent !== null &&
    expectedMarginPercent < rule.minMarginPercent
  ) {
    skipReasons.push(
      `Margin ${expectedMarginPercent.toFixed(1)}% < min ${rule.minMarginPercent}%`,
    );
  }

  return {
    action: skipReasons.length === 0 ? "BUY" : "SKIP",
    analysis,
    matchedRule: rule,
    skipReasons,
  };
}
