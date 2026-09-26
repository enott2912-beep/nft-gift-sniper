import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Listing, Rule } from "../../src/db/schema/index.js";

const {
  mockFindMatchingRules,
  mockGetFloorPrice,
  mockComputeFairValue,
  mockRecheckFloorListing,
  mockDb,
} = vi.hoisted(() => {
  const mockFindMatchingRules = vi.fn();
  const mockGetFloorPrice = vi.fn();
  const mockComputeFairValue = vi.fn();
  const mockRecheckFloorListing = vi.fn();

  const mockDb = {
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve()),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => Promise.resolve()),
    })),
  };

  return {
    mockFindMatchingRules,
    mockGetFloorPrice,
    mockComputeFairValue,
    mockRecheckFloorListing,
    mockDb,
  };
});

vi.mock("../../src/db/client.js", () => ({
  db: mockDb,
  closeDb: vi.fn(),
}));

vi.mock("../../src/strategy/filters.js", () => ({
  findMatchingRules: mockFindMatchingRules,
}));

vi.mock("../../src/pricing/floor-price.js", () => ({
  getFloorPrice: mockGetFloorPrice,
}));

vi.mock("../../src/pricing/fair-value.js", () => ({
  computeFairValue: mockComputeFairValue,
}));

vi.mock("../../src/marketplaces/telegram-stars/resale-scan.js", () => ({
  recheckFloorListing: mockRecheckFloorListing,
}));

import { evaluateListing } from "../../src/strategy/strategy-engine.js";

describe("Strategy: evaluateListing", () => {
  const baseListing: Listing = {
    slug: "gift-candidate-1",
    giftId: "gift-100",
    title: "Awesome Gift",
    modelId: "m1",
    modelName: "Diamond",
    modelRarityPermille: 10,
    backdropId: "b1",
    backdropName: "Red",
    backdropRarityPermille: 50,
    patternId: "p1",
    patternName: "Gold",
    patternRarityPermille: 100,
    resalePriceStars: 500,
    listedAt: new Date(),
    updatedAt: new Date(),
    lastSeenAt: new Date(),
    status: "active",
    wouldBuyAt: null,
    rawPayload: {},
  };

  const matchingRule: Rule = {
    id: 1,
    giftId: "gift-100",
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

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return null if no matching rules exist", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([]);

    const result = await evaluateListing(baseListing, 0.2);
    expect(result).toBeNull();
  });

  it("should return null if floor price is not available", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([matchingRule]);
    mockGetFloorPrice.mockResolvedValueOnce({
      floorPrice: null,
      netFloorPrice: null,
      activeCount: 1,
      floorListingSlug: null,
      floorListingLastSeenAt: null,
    });

    const result = await evaluateListing(baseListing, 0.2);
    expect(result).toBeNull();
  });

  it("should return SKIP decision when rule conditions are not met", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([matchingRule]);
    mockGetFloorPrice.mockResolvedValueOnce({
      floorPrice: 520, // only 4% discount from 500
      netFloorPrice: 416,
      activeCount: 5,
      floorListingSlug: "floor-slug-1",
      floorListingLastSeenAt: new Date(),
    });
    mockComputeFairValue.mockResolvedValueOnce({
      fairValueStars: 550,
      baseFloorPrice: 520,
      rarityPremiumPercent: 5,
      attributeRarities: [],
    });

    const result = await evaluateListing(baseListing, 0.2);
    expect(result?.action).toBe("SKIP");
    expect(result?.skipReasons.length).toBeGreaterThan(0);
    // Should NOT persist would_buy for SKIP
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("should return BUY and persist would_buy when all conditions pass and floor re-check passes", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([matchingRule]);
    mockGetFloorPrice.mockResolvedValueOnce({
      floorPrice: 1000,
      netFloorPrice: 800,
      activeCount: 5,
      floorListingSlug: "floor-slug-1",
      floorListingLastSeenAt: new Date(),
    });
    mockComputeFairValue.mockResolvedValueOnce({
      fairValueStars: 1000,
      baseFloorPrice: 1000,
      rarityPremiumPercent: 0,
      attributeRarities: [],
    });
    mockRecheckFloorListing.mockResolvedValueOnce({ ok: true });

    const mockClient = {} as any;
    const result = await evaluateListing(baseListing, 0.2, mockClient);

    expect(result?.action).toBe("BUY");
    expect(mockRecheckFloorListing).toHaveBeenCalledWith(
      mockClient,
      baseListing.giftId,
      "floor-slug-1",
      1000,
    );
    // Should persist would_buy
    expect(mockDb.update).toHaveBeenCalled();
    expect(mockDb.insert).toHaveBeenCalled();
  });

  it("should guard against stale floor: return null if floor re-check fails", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([matchingRule]);
    mockGetFloorPrice.mockResolvedValueOnce({
      floorPrice: 1000,
      netFloorPrice: 800,
      activeCount: 5,
      floorListingSlug: "floor-slug-1",
      floorListingLastSeenAt: new Date(),
    });
    mockComputeFairValue.mockResolvedValueOnce({
      fairValueStars: 1000,
      baseFloorPrice: 1000,
      rarityPremiumPercent: 0,
      attributeRarities: [],
    });
    mockRecheckFloorListing.mockResolvedValueOnce({
      ok: false,
      reason: "Floor lot sold out or price changed",
    });

    const mockClient = {} as any;
    const result = await evaluateListing(baseListing, 0.2, mockClient);

    // Stale floor must skip decision!
    expect(result).toBeNull();
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("should guard against stale floor: return null if floor re-check throws error", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([matchingRule]);
    mockGetFloorPrice.mockResolvedValueOnce({
      floorPrice: 1000,
      netFloorPrice: 800,
      activeCount: 5,
      floorListingSlug: "floor-slug-1",
      floorListingLastSeenAt: new Date(),
    });
    mockComputeFairValue.mockResolvedValueOnce(null);
    mockRecheckFloorListing.mockRejectedValueOnce(new Error("Network timeout during recheck"));

    const mockClient = {} as any;
    const result = await evaluateListing(baseListing, 0.2, mockClient);

    expect(result).toBeNull();
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("should respect options.persist = false (e.g. backtesting)", async () => {
    mockFindMatchingRules.mockResolvedValueOnce([matchingRule]);
    mockGetFloorPrice.mockResolvedValueOnce({
      floorPrice: 1000,
      netFloorPrice: 800,
      activeCount: 5,
      floorListingSlug: "floor-slug-1",
      floorListingLastSeenAt: new Date(),
    });
    mockComputeFairValue.mockResolvedValueOnce(null);

    const result = await evaluateListing(baseListing, 0.2, undefined, {
      persist: false,
    });

    expect(result?.action).toBe("BUY");
    expect(mockDb.update).not.toHaveBeenCalled();
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});
