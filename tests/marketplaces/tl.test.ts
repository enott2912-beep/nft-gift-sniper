import { describe, it, expect } from "vitest";
import {
  InputInvoiceStarGiftResale,
  buildResaleInvoice,
  GetResaleStarGiftsRequest,
  GetStarGiftsRequest,
  ensureTlRegistered,
} from "../../src/marketplaces/telegram-stars/tl.js";

describe("Marketplaces: TL Serialization", () => {
  it("should ensure TL objects are registered without error", () => {
    expect(() => ensureTlRegistered()).not.toThrow();
  });

  describe("InputInvoiceStarGiftResale", () => {
    it("should construct and serialize invoice correctly", () => {
      const mockPeer = {
        getBytes: () => Buffer.from([0x01, 0x02, 0x03, 0x04]),
      };

      const invoice = buildResaleInvoice("test-gift-slug", mockPeer);
      expect(invoice).toBeInstanceOf(InputInvoiceStarGiftResale);
      expect(invoice.CONSTRUCTOR_ID).toBe(0xc39f5324);
      expect(invoice.className).toBe("InputInvoiceStarGiftResale");

      const bytes = invoice.getBytes();
      expect(Buffer.isBuffer(bytes)).toBe(true);
      expect(bytes.length).toBeGreaterThan(16);

      // Check constructor ID at offset 0
      expect(bytes.readUInt32LE(0)).toBe(0xc39f5324);
      // Check flags at offset 4
      expect(bytes.readInt32LE(4)).toBe(0);
      // Check string content is present
      expect(bytes.toString("utf8")).toContain("test-gift-slug");
    });
  });

  describe("GetResaleStarGiftsRequest", () => {
    it("should serialize request with default flags", () => {
      const req = new GetResaleStarGiftsRequest({
        giftId: "123456789",
        offset: "",
        limit: 50,
      });

      expect(req.CONSTRUCTOR_ID).toBe(0x7a5fa236);
      expect(req.className).toBe("payments.GetResaleStarGifts");

      const bytes = req.getBytes();
      expect(bytes.readUInt32LE(0)).toBe(0x7a5fa236);
      expect(bytes.readInt32LE(4)).toBe(0); // flags = 0
    });

    it("should set sortByPrice and starsOnly flag bits correctly", () => {
      const req = new GetResaleStarGiftsRequest({
        giftId: "123456789",
        offset: "abc",
        limit: 100,
        sortByPrice: true, // bit 1 (2)
        starsOnly: true, // bit 5 (32)
      });

      const bytes = req.getBytes();
      const flags = bytes.readInt32LE(4);
      // 2 | 32 = 34
      expect(flags).toBe(34);
      expect(flags & (1 << 1)).toBeTruthy();
      expect(flags & (1 << 5)).toBeTruthy();
    });
  });

  describe("GetStarGiftsRequest", () => {
    it("should serialize GetStarGiftsRequest with constructor id and hash", () => {
      const req = new GetStarGiftsRequest({ hash: 12345 });
      expect(req.CONSTRUCTOR_ID).toBe(0xc4563590);

      const bytes = req.getBytes();
      expect(bytes.readUInt32LE(0)).toBe(0xc4563590);
      expect(bytes.readInt32LE(4)).toBe(12345);
    });
  });
});
