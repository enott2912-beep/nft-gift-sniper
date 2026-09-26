import { describe, it, expect, vi, beforeEach } from "vitest";
import BigInteger from "big-integer";

const {
  mockEnv,
  mockDb,
  mockAssertCanPurchase,
  mockRecordSpend,
  mockGetResaleCommissionPermille,
  mockGetFloorPrice,
  mockSendNotification,
  mockFetchResaleStarGifts,
} = vi.hoisted(() => {
  const mockEnv = {
    BUYER_ENABLED: false,
  };

  const mockDbListing = {
    giftId: "gift-type-1",
    resalePriceStars: 500,
    status: "active",
    slug: "target-gift-slug",
  };

  const mockDbPurchase = {
    id: "purchase-uuid-1",
    slug: "target-gift-slug",
    giftId: "gift-type-1",
    priceStars: 500,
    status: "completed",
    paymentFormId: "998877",
  };

  const mockDb = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([mockDbListing])),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(() => Promise.resolve([mockDbPurchase])),
      })),
    })),
    mockDbListing,
    mockDbPurchase,
  };

  const mockAssertCanPurchase = vi.fn().mockResolvedValue(undefined);
  const mockRecordSpend = vi.fn().mockResolvedValue(undefined);
  const mockGetResaleCommissionPermille = vi.fn().mockResolvedValue(800);
  const mockGetFloorPrice = vi.fn().mockResolvedValue({ floorPrice: 1000 });
  const mockSendNotification = vi.fn().mockResolvedValue(undefined);
  const mockFetchResaleStarGifts = vi.fn();

  return {
    mockEnv,
    mockDb,
    mockAssertCanPurchase,
    mockRecordSpend,
    mockGetResaleCommissionPermille,
    mockGetFloorPrice,
    mockSendNotification,
    mockFetchResaleStarGifts,
  };
});

vi.mock("../../src/config/env.js", () => ({
  env: mockEnv,
}));

vi.mock("../../src/db/client.js", () => ({
  db: mockDb,
  closeDb: vi.fn(),
}));

vi.mock("../../src/risk/risk-manager.js", () => ({
  assertCanPurchase: mockAssertCanPurchase,
  recordSpend: mockRecordSpend,
  RiskRejectionError: class RiskRejectionError extends Error {
    constructor(msg: string) {
      super(msg);
      this.name = "RiskRejectionError";
    }
  },
}));

vi.mock("../../src/marketplaces/telegram-stars/app-config.js", () => ({
  getResaleCommissionPermille: mockGetResaleCommissionPermille,
}));

vi.mock("../../src/pricing/floor-price.js", () => ({
  getFloorPrice: mockGetFloorPrice,
}));

vi.mock("../../src/notifications/telegram.js", () => ({
  sendNotification: mockSendNotification,
  giftUrl: vi.fn((slug: string) => `https://t.me/nft/${slug}`),
}));

vi.mock("../../src/marketplaces/telegram-stars/client.js", () => ({
  fetchResaleStarGifts: mockFetchResaleStarGifts,
}));

import {
  extractInvoiceTotalStars,
  extractPaymentFormId,
  purchaseResaleGift,
} from "../../src/buyer/stars-buyer.js";
import { RiskRejectionError } from "../../src/risk/risk-manager.js";

describe("Buyer: stars-buyer helper functions", () => {
  it("extractInvoiceTotalStars should sum amount items", () => {
    const invoice = {
      prices: [
        { amount: 200 },
        { amount: "300" },
        { amount: BigInt(50) },
      ],
    };
    expect(extractInvoiceTotalStars(invoice)).toBe(550);
  });

  it("extractPaymentFormId should convert various formats to BigInteger", () => {
    expect(extractPaymentFormId({ formId: 12345 })).toEqual(BigInteger(12345));
    expect(extractPaymentFormId({ formId: BigInt(67890) })).toEqual(BigInteger(67890));
    expect(extractPaymentFormId({ formId: "99999" })).toEqual(BigInteger(99999));
  });
});

describe("Buyer: purchaseResaleGift pipeline & gating", () => {
  const mockClient = {
    invoke: vi.fn(),
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.BUYER_ENABLED = false;
  });

  it("DEFENSE-IN-DEPTH: should throw Error when BUYER_ENABLED is false", async () => {
    mockEnv.BUYER_ENABLED = false;

    await expect(
      purchaseResaleGift(mockClient, "target-gift-slug", 500),
    ).rejects.toThrow("Buyer disabled (BUYER_ENABLED=false)");

    expect(mockAssertCanPurchase).not.toHaveBeenCalled();
    expect(mockClient.invoke).not.toHaveBeenCalled();
  });

  it("should reject if listing is not active in DB", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockDb.select.mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([])), // empty -> not found
      })),
    } as any);

    await expect(
      purchaseResaleGift(mockClient, "target-gift-slug", 500),
    ).rejects.toThrow(RiskRejectionError);
  });

  it("should reject if live resale market price does not match expected price", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockDb.select.mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([mockDb.mockDbListing])),
      })),
    } as any);

    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [
        { slug: "target-gift-slug", resellStars: 600 }, // live price is 600, DB price was 500
      ],
      nextOffset: "",
    });

    await expect(
      purchaseResaleGift(mockClient, "target-gift-slug", 500),
    ).rejects.toThrow(RiskRejectionError);
  });

  it("should reject if live floor dropped below candidate price", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockDb.select.mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([mockDb.mockDbListing])),
      })),
    } as any);

    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "target-gift-slug", resellStars: 500 }],
      nextOffset: "",
    });

    // Floor dropped to 450 (below candidate 500)
    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 450 });

    await expect(
      purchaseResaleGift(mockClient, "target-gift-slug", 500),
    ).rejects.toThrow(/no longer below floor/);
  });

  it("should reject if payment form invoice price does not match expected price", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockDb.select.mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([mockDb.mockDbListing])),
      })),
    } as any);

    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "target-gift-slug", resellStars: 500 }],
      nextOffset: "",
    });

    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    // Payment form returns 600 instead of expected 500
    mockClient.invoke.mockResolvedValueOnce({
      className: "payments.PaymentForm",
      formId: 12345,
      invoice: {
        prices: [{ amount: 600 }],
      },
    });

    await expect(
      purchaseResaleGift(mockClient, "target-gift-slug", 500),
    ).rejects.toThrow(/Payment form price mismatch/);
  });

  it("should execute complete purchase pipeline when all verifications pass", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockDb.select.mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([mockDb.mockDbListing])),
      })),
    } as any);

    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "target-gift-slug", resellStars: 500 }],
      nextOffset: "",
    });

    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    // 1. Get payment form invocation
    mockClient.invoke.mockResolvedValueOnce({
      className: "payments.PaymentForm",
      formId: 998877,
      invoice: {
        prices: [{ amount: 500 }],
      },
    });

    // 2. Send stars form invocation
    mockClient.invoke.mockResolvedValueOnce({
      className: "Updates",
      id: "update-123",
    });

    const result = await purchaseResaleGift(mockClient, "target-gift-slug", 500);

    expect(result).toEqual(mockDb.mockDbPurchase);
    expect(mockAssertCanPurchase).toHaveBeenCalledWith(500);
    expect(mockRecordSpend).toHaveBeenCalledWith(500);
    expect(mockSendNotification).toHaveBeenCalledTimes(1);
    expect(mockClient.invoke).toHaveBeenCalledTimes(2);
  });

  it("should propagate fatal RPC error during getPaymentForm", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockDb.select.mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([mockDb.mockDbListing])),
      })),
    } as any);

    mockFetchResaleStarGifts.mockResolvedValueOnce({
      gifts: [{ slug: "target-gift-slug", resellStars: 500 }],
      nextOffset: "",
    });

    mockGetFloorPrice.mockResolvedValueOnce({ floorPrice: 1000 });

    mockClient.invoke.mockRejectedValueOnce(new Error("SESSION_REVOKED"));

    await expect(
      purchaseResaleGift(mockClient, "target-gift-slug", 500),
    ).rejects.toThrow("SESSION_REVOKED");
  });
});
