import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb, mockDbSelectResults } = vi.hoisted(() => {
  const mockDbSelectResults = {
    aggregateResult: [{ minPrice: 1000, count: 5 }],
    floorListingResult: [{ slug: "floor-item-1", lastSeenAt: new Date("2026-09-26T12:00:00Z") }],
  };

  const mockDb = {
    select: vi.fn((_fields?: unknown) => ({
      from: vi.fn((_table?: unknown) => ({
        where: vi.fn((_conditions?: unknown) => {
          // If called for floorListing (which has orderBy and limit)
          return {
            orderBy: vi.fn(() => ({
              limit: vi.fn(() => Promise.resolve(mockDbSelectResults.floorListingResult)),
            })),
            // Or if directly awaited (for aggregate minPrice and count)
            then: (resolve: (val: unknown) => void) =>
              resolve(mockDbSelectResults.aggregateResult),
          };
        }),
      })),
    })),
  };

  return { mockDb, mockDbSelectResults };
});

vi.mock("../../src/db/client.js", () => ({
  db: mockDb,
  closeDb: vi.fn(),
}));

vi.mock("../../src/config/env.js", () => ({
  env: {
    MAX_FLOOR_AGE_MS: 7200000,
    MIN_FLOOR_SAMPLE_SIZE: 3,
  },
}));

import { getFloorPrice } from "../../src/pricing/floor-price.js";

describe("Pricing: getFloorPrice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should reject floor price if activeCount is below MIN_FLOOR_SAMPLE_SIZE", async () => {
    mockDbSelectResults.aggregateResult = [{ minPrice: 500, count: 2 }]; // 2 < 3

    const result = await getFloorPrice({ giftId: "gift-1" }, 0.2);

    expect(result.floorPrice).toBeNull();
    expect(result.netFloorPrice).toBeNull();
    expect(result.activeCount).toBe(2);
    expect(result.floorListingSlug).toBeNull();
  });

  it("should calculate floor and net floor price correctly with sample size >= 3", async () => {
    mockDbSelectResults.aggregateResult = [{ minPrice: 1000, count: 5 }];
    mockDbSelectResults.floorListingResult = [
      { slug: "floor-slug-123", lastSeenAt: new Date("2026-09-26T12:00:00Z") },
    ];

    // commissionRate = 0.20 (Telegram 20% fee, seller keeps 80%)
    // netFloorPrice = Math.floor(1000 * 0.8) = 800
    const result = await getFloorPrice({ giftId: "gift-1", excludeSlug: "candidate-slug" }, 0.2);

    expect(result.floorPrice).toBe(1000);
    expect(result.netFloorPrice).toBe(800);
    expect(result.activeCount).toBe(5);
    expect(result.floorListingSlug).toBe("floor-slug-123");
    expect(result.floorListingLastSeenAt).toEqual(new Date("2026-09-26T12:00:00Z"));
  });

  it("should handle null minPrice even if count >= MIN_FLOOR_SAMPLE_SIZE", async () => {
    mockDbSelectResults.aggregateResult = [{ minPrice: null as any, count: 4 }];
    mockDbSelectResults.floorListingResult = [];

    const result = await getFloorPrice({ giftId: "gift-1" }, 0.2);

    expect(result.floorPrice).toBeNull();
    expect(result.netFloorPrice).toBeNull();
    expect(result.activeCount).toBe(4);
  });
});
