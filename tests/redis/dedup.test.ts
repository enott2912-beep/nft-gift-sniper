import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockRedis } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const mockRedis = {
    set: vi.fn((key: string, _val: string, _ex: string, _ttl: number, nx: string) => {
      if (nx === "NX" && store.has(key)) {
        return Promise.resolve(null);
      }
      store.set(key, "1");
      return Promise.resolve("OK");
    }),
    store,
  };
  return { mockRedis };
});

vi.mock("../../src/redis/client.js", () => ({
  redis: mockRedis,
  closeRedis: vi.fn(),
}));

vi.mock("../../src/config/env.js", () => ({
  env: {
    DEDUP_TTL_SECONDS: 3600,
  },
}));

import { claimListing } from "../../src/redis/dedup.js";

describe("Redis: claimListing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRedis.store.clear();
  });

  it("should return true for a newly observed listing", async () => {
    const claimed = await claimListing("slug-123", 500);
    expect(claimed).toBe(true);
    expect(mockRedis.set).toHaveBeenCalledWith(
      "listing:slug-123:500",
      "1",
      "EX",
      3600,
      "NX",
    );
  });

  it("should return false for duplicate listing at same price", async () => {
    const first = await claimListing("slug-123", 500);
    expect(first).toBe(true);

    const second = await claimListing("slug-123", 500);
    expect(second).toBe(false);
  });

  it("should return true if same slug appears at a different price", async () => {
    const first = await claimListing("slug-123", 500);
    expect(first).toBe(true);

    const priceDrop = await claimListing("slug-123", 450);
    expect(priceDrop).toBe(true);
  });
});
