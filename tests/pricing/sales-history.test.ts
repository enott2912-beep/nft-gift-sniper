import { describe, it, expect } from "vitest";
import { getSalesHistory } from "../../src/pricing/sales-history.js";

describe("Pricing: getSalesHistory", () => {
  it("should return available: false with explanation", async () => {
    const history = await getSalesHistory("gift-123");
    expect(history.available).toBe(false);
    expect(history.reason).toContain("No completed sales data source");
  });
});
