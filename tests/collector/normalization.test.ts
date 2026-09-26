import { describe, it, expect, vi } from "vitest";

vi.mock("../../src/db/client.js", () => ({
  db: {},
  closeDb: vi.fn(),
}));

vi.mock("../../src/marketplaces/telegram-stars/app-config.js", () => ({
  getResaleCommissionPermille: vi.fn().mockResolvedValue(800),
}));

import {
  rotateGiftIds,
  normalizeListing,
  createCollectorSession,
} from "../../src/collector/listing-collector.js";

describe("Collector: rotateGiftIds", () => {
  const giftIds = ["id-1", "id-2", "id-3", "id-4"];

  it("should return unchanged list if lastCompletedGiftId is null", () => {
    expect(rotateGiftIds(giftIds, null)).toEqual(giftIds);
  });

  it("should rotate list starting after the last completed gift", () => {
    // If id-2 was completed, sweep should resume from id-3, id-4, then id-1, id-2
    expect(rotateGiftIds(giftIds, "id-2")).toEqual([
      "id-3",
      "id-4",
      "id-1",
      "id-2",
    ]);
  });

  it("should rotate to start if last element was completed", () => {
    expect(rotateGiftIds(giftIds, "id-4")).toEqual([
      "id-1",
      "id-2",
      "id-3",
      "id-4",
    ]);
  });

  it("should fallback to original list if last completed id is not in current catalog", () => {
    expect(rotateGiftIds(giftIds, "id-removed")).toEqual(giftIds);
  });
});

describe("Collector: normalizeListing", () => {
  const seenAt = new Date("2026-09-26T12:00:00Z");

  it("should normalize valid raw gift with direct resellStars", () => {
    const rawGift = {
      slug: "nft-gift-123",
      title: "Golden Dragon",
      resellStars: 1500,
      date: 1770000000,
      attributes: [
        {
          className: "StarGiftAttributeModel",
          id: "m-1",
          name: "Golden Dragon",
          rarityPermille: 10,
        },
        {
          className: "StarGiftAttributeBackdrop",
          id: "b-1",
          name: "Fiery Red",
          rarityPermille: 50,
        },
        {
          className: "StarGiftAttributePattern",
          id: "p-1",
          name: "Embers",
          rarityPermille: 100,
        },
      ],
    };

    const normalized = normalizeListing("dragon-gift-type", rawGift, seenAt);

    expect(normalized).not.toBeNull();
    expect(normalized?.slug).toBe("nft-gift-123");
    expect(normalized?.giftId).toBe("dragon-gift-type");
    expect(normalized?.title).toBe("Golden Dragon");
    expect(normalized?.resalePriceStars).toBe(1500);
    expect(normalized?.modelName).toBe("Golden Dragon");
    expect(normalized?.modelRarityPermille).toBe(10);
    expect(normalized?.backdropName).toBe("Fiery Red");
    expect(normalized?.backdropRarityPermille).toBe(50);
    expect(normalized?.patternName).toBe("Embers");
    expect(normalized?.patternRarityPermille).toBe(100);
    expect(normalized?.status).toBe("active");
    expect(normalized?.lastSeenAt).toEqual(seenAt);
  });

  it("should extract price from resellAmount array when resellStars is absent", () => {
    const rawGift = {
      slug: "nft-gift-amount",
      title: "Silver Fox",
      resellAmount: [{ amount: "800" }],
    };

    const normalized = normalizeListing("fox-type", rawGift, seenAt);
    expect(normalized?.resalePriceStars).toBe(800);
  });

  it("should return null if slug is missing", () => {
    const invalidGift = {
      title: "Nameless",
      resellStars: 500,
    };

    expect(normalizeListing("test", invalidGift, seenAt)).toBeNull();
  });

  it("should return null if resale price is missing", () => {
    const invalidGift = {
      slug: "nft-gift-noprice",
      title: "No Price",
    };

    expect(normalizeListing("test", invalidGift, seenAt)).toBeNull();
  });

  it("should return null if raw gift is not an object", () => {
    expect(normalizeListing("test", null, seenAt)).toBeNull();
    expect(normalizeListing("test", "string", seenAt)).toBeNull();
  });
});

describe("Collector: createCollectorSession", () => {
  it("should compute commission rate from permille", async () => {
    const mockClient = {} as any;
    // 800 permille -> 1 - 800/1000 = 0.20
    const rate = await createCollectorSession(mockClient);
    expect(rate).toBeCloseTo(0.20, 4);
  });
});
