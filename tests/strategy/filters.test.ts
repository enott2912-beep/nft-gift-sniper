import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Listing, Rule } from "../../src/db/schema/index.js";

const { mockRules, mockDb } = vi.hoisted(() => {
  const mockRules: Rule[] = [];
  const mockDb = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve(mockRules)),
      })),
    })),
  };
  return { mockRules, mockDb };
});

vi.mock("../../src/db/client.js", () => ({
  db: mockDb,
  closeDb: vi.fn(),
}));

import { findMatchingRules } from "../../src/strategy/filters.js";

describe("Strategy: findMatchingRules", () => {
  beforeEach(() => {
    mockRules.length = 0;
  });

  const baseListing: Listing = {
    slug: "gift-123",
    giftId: "gift-type-A",
    title: "Rare Gift",
    modelId: "m1",
    modelName: "Diamond",
    modelRarityPermille: 10,
    backdropId: "b1",
    backdropName: "Neon Blue",
    backdropRarityPermille: 50,
    patternId: "p1",
    patternName: "Stars",
    patternRarityPermille: 100,
    resalePriceStars: 500,
    listedAt: new Date(),
    updatedAt: new Date(),
    lastSeenAt: new Date(),
    status: "active",
    wouldBuyAt: null,
    rawPayload: {},
  };

  it("should match global rules (where giftId and attributes are null)", async () => {
    const globalRule: Rule = {
      id: 1,
      giftId: null,
      modelName: null,
      backdropName: null,
      patternName: null,
      maxPriceStars: 1000,
      minDiscountPercent: 20,
      minExpectedProfit: 50,
      minMarginPercent: 10,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    mockRules.push(globalRule);

    const matches = await findMatchingRules(baseListing);
    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe(1);
  });

  it("should match rules specific to giftId and attributes", async () => {
    const specificRule: Rule = {
      id: 2,
      giftId: "gift-type-A",
      modelName: "Diamond",
      backdropName: null,
      patternName: null,
      maxPriceStars: 800,
      minDiscountPercent: 15,
      minExpectedProfit: null,
      minMarginPercent: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mismatchGiftIdRule: Rule = {
      id: 3,
      giftId: "gift-type-B",
      modelName: null,
      backdropName: null,
      patternName: null,
      maxPriceStars: 800,
      minDiscountPercent: null,
      minExpectedProfit: null,
      minMarginPercent: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mismatchAttributeRule: Rule = {
      id: 4,
      giftId: "gift-type-A",
      modelName: "Gold", // listing is Diamond
      backdropName: null,
      patternName: null,
      maxPriceStars: 800,
      minDiscountPercent: null,
      minExpectedProfit: null,
      minMarginPercent: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    mockRules.push(specificRule, mismatchGiftIdRule, mismatchAttributeRule);

    const matches = await findMatchingRules(baseListing);
    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe(2);
  });

  it("should sort rules by specificity (more specific attributes first)", async () => {
    const globalRule: Rule = {
      id: 10,
      giftId: "gift-type-A",
      modelName: null,
      backdropName: null,
      patternName: null,
      maxPriceStars: 500,
      minDiscountPercent: null,
      minExpectedProfit: null,
      minMarginPercent: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const oneAttrRule: Rule = {
      id: 20,
      giftId: "gift-type-A",
      modelName: "Diamond",
      backdropName: null,
      patternName: null,
      maxPriceStars: 500,
      minDiscountPercent: null,
      minExpectedProfit: null,
      minMarginPercent: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const threeAttrRule: Rule = {
      id: 30,
      giftId: "gift-type-A",
      modelName: "Diamond",
      backdropName: "Neon Blue",
      patternName: "Stars",
      maxPriceStars: 500,
      minDiscountPercent: null,
      minExpectedProfit: null,
      minMarginPercent: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Push in arbitrary order
    mockRules.push(globalRule, threeAttrRule, oneAttrRule);

    const matches = await findMatchingRules(baseListing);
    expect(matches.map((r) => r.id)).toEqual([30, 20, 10]);
  });
});
