import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockFetchResaleStarGifts } = vi.hoisted(() => {
  const mockFetchResaleStarGifts = vi.fn();
  return { mockFetchResaleStarGifts };
});

vi.mock("../../src/marketplaces/telegram-stars/client.js", () => ({
  fetchResaleStarGifts: mockFetchResaleStarGifts,
}));

import {
  toNumber,
  asRecord,
  findResaleGiftBySlug,
  getResalePriceStars,
  recheckFloorListing,
  _clearFloorRecheckCache,
} from "../../src/marketplaces/telegram-stars/resale-scan.js";

describe("Marketplaces: resale-scan helpers", () => {
  it("toNumber should parse numbers, bigints, strings, objects", () => {
    expect(toNumber(42)).toBe(42);
    expect(toNumber(BigInt(100))).toBe(100);
    expect(toNumber("250")).toBe(250);
    expect(toNumber({ toString: () => "500" })).toBe(500);
    expect(toNumber("invalid")).toBeNull();
    expect(toNumber(null)).toBeNull();
    expect(toNumber(undefined)).toBeNull();
    expect(toNumber(NaN)).toBeNull();
    expect(toNumber(Infinity)).toBeNull();
  });

  it("asRecord should validate objects", () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord(null)).toBeUndefined();
    expect(asRecord(undefined)).toBeUndefined();
    expect(asRecord("string")).toBeUndefined();
    expect(asRecord(123)).toBeUndefined();
  });

  it("findResaleGiftBySlug should find item by slug in gifts array", () => {
    const gifts = [
      { slug: "gift-a", stars: 100 },
      { slug: "gift-b", stars: 200 },
    ];
    expect(findResaleGiftBySlug(gifts, "gift-b")).toEqual({ slug: "gift-b", stars: 200 });
    expect(findResaleGiftBySlug(gifts, "gift-c")).toBeUndefined();
  });

  it("getResalePriceStars should parse price from various field formats", () => {
    expect(getResalePriceStars({ resellStars: 150 })).toBe(150);
    expect(getResalePriceStars({ resaleStars: "200" })).toBe(200);
    expect(getResalePriceStars({ stars: 300 })).toBe(300);
    expect(
      getResalePriceStars({
        resellAmount: [{ amount: "450" }],
      }),
    ).toBe(450);
    expect(getResalePriceStars({})).toBeNull();
  });
});

describe("Marketplaces: recheckFloorListing", () => {
  const mockClient = {} as any;

  beforeEach(() => {
    vi.clearAllMocks();
    _clearFloorRecheckCache();
  });

  it("should return ok: true when floor item is present with expected price", async () => {
    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [
        { slug: "floor-slug", resellStars: 500 },
        { slug: "other-slug", resellStars: 600 },
      ],
      nextOffset: "",
    });

    const result = await recheckFloorListing(
      mockClient,
      "gift-id-1",
      "floor-slug",
      500,
    );

    expect(result).toEqual({ ok: true });
    expect(mockFetchResaleStarGifts).toHaveBeenCalledWith(
      mockClient,
      "gift-id-1",
      "",
      100,
    );
  });

  it("should use cache on subsequent checks within TTL", async () => {
    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "floor-slug", resellStars: 500 }],
      nextOffset: "",
    });

    const first = await recheckFloorListing(mockClient, "gift-id-1", "floor-slug", 500);
    expect(first).toEqual({ ok: true });
    expect(mockFetchResaleStarGifts).toHaveBeenCalledTimes(1);

    // Second check should be cached
    const second = await recheckFloorListing(mockClient, "gift-id-1", "floor-slug", 500);
    expect(second).toEqual({ ok: true });
    expect(mockFetchResaleStarGifts).toHaveBeenCalledTimes(1); // not called again!
  });

  it("should return ok: false if floor listing is no longer present on market", async () => {
    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "different-slug", resellStars: 500 }],
      nextOffset: "",
    });

    const result = await recheckFloorListing(
      mockClient,
      "gift-id-1",
      "floor-slug",
      500,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("no longer present on the resale market");
    }
  });

  it("should return ok: false if floor listing price changed", async () => {
    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "floor-slug", resellStars: 700 }], // changed from 500 to 700
      nextOffset: "",
    });

    const result = await recheckFloorListing(
      mockClient,
      "gift-id-1",
      "floor-slug",
      500,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("price changed: expected 500, now 700");
    }
  });

  it("should paginate until floor lot is found", async () => {
    mockFetchResaleStarGifts
      .mockResolvedValueOnce({
        gifts: [{ slug: "page1-item", resellStars: 400 }],
        nextOffset: "offset-page-2",
      })
      .mockResolvedValueOnce({
        gifts: [{ slug: "floor-slug", resellStars: 500 }],
        nextOffset: "",
      });

    const result = await recheckFloorListing(
      mockClient,
      "gift-id-1",
      "floor-slug",
      500,
    );

    expect(result).toEqual({ ok: true });
    expect(mockFetchResaleStarGifts).toHaveBeenCalledTimes(2);
  });
});
