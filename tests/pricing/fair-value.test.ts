import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockGetFloorPrice } = vi.hoisted(() => {
  const mockGetFloorPrice = vi.fn();
  return { mockGetFloorPrice };
});

vi.mock("../../src/pricing/floor-price.js", () => ({
  getFloorPrice: mockGetFloorPrice,
}));

import { computeFairValue } from "../../src/pricing/fair-value.js";

describe("Pricing: computeFairValue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return null if floor price is null", async () => {
    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: null });

    const result = await computeFairValue(
      {
        giftId: "gift-1",
        modelName: "Basic",
        backdropName: null,
        patternName: null,
        modelRarityPermille: 500,
        backdropRarityPermille: null,
        patternRarityPermille: null,
      },
      0.2,
    );

    expect(result).toBeNull();
  });

  it("should calculate 0% premium for common attributes (500‰)", async () => {
    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    const result = await computeFairValue(
      {
        giftId: "gift-1",
        modelName: "Common Model",
        backdropName: null,
        patternName: null,
        modelRarityPermille: 500, // 500‰ -> freqRatio = 1.0 -> log10(1) = 0 -> premium = 0
        backdropRarityPermille: null,
        patternRarityPermille: null,
      },
      0.2,
    );

    expect(result).not.toBeNull();
    expect(result?.fairValueStars).toBe(1000);
    expect(result?.rarityPremiumPercent).toBe(0);
    expect(result?.attributeRarities).toHaveLength(1);
    expect(result?.attributeRarities[0]).toEqual({
      attributeType: "model",
      name: "Common Model",
      rarityPermille: 500,
      frequencyPercent: 50,
    });
  });

  it("should calculate correct premium for rare attribute (e.g. 50‰)", async () => {
    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    // 50‰ -> freqRatio = 50 / 500 = 0.1 -> -log10(0.1) = 1.0 -> premium = 1.0 * 0.3 = 0.30 (+30%)
    const result = await computeFairValue(
      {
        giftId: "gift-1",
        modelName: "Rare Model",
        backdropName: null,
        patternName: null,
        modelRarityPermille: 50,
        backdropRarityPermille: null,
        patternRarityPermille: null,
      },
      0.2,
    );

    expect(result).not.toBeNull();
    expect(result?.rarityPremiumPercent).toBeCloseTo(30, 1);
    expect(result?.fairValueStars).toBe(1300);
  });

  it("should combine premiums across multiple rare attributes", async () => {
    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    // Model: 50‰ (+30% -> 1.30)
    // Backdrop: 50‰ (+30% -> 1.30)
    // Combined: 1.30 * 1.30 = 1.69 (+69%) -> 1690 Stars
    const result = await computeFairValue(
      {
        giftId: "gift-1",
        modelName: "Rare Model",
        backdropName: "Rare Backdrop",
        patternName: null,
        modelRarityPermille: 50,
        backdropRarityPermille: 50,
        patternRarityPermille: null,
      },
      0.2,
    );

    expect(result).not.toBeNull();
    expect(result?.rarityPremiumPercent).toBeCloseTo(69, 1);
    expect(result?.fairValueStars).toBe(1690);
    expect(result?.attributeRarities).toHaveLength(2);
  });

  it("should ignore dimensions with missing names or permilles", async () => {
    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    const result = await computeFairValue(
      {
        giftId: "gift-1",
        modelName: null,
        backdropName: "Backdrop",
        patternName: null,
        modelRarityPermille: 10, // ignored because modelName is null
        backdropRarityPermille: null, // ignored because permille is null
        patternRarityPermille: null,
      },
      0.2,
    );

    expect(result).not.toBeNull();
    expect(result?.rarityPremiumPercent).toBe(0);
    expect(result?.fairValueStars).toBe(1000);
    expect(result?.attributeRarities).toHaveLength(0);
  });
});
