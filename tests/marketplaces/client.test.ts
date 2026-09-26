import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockSendNotification } = vi.hoisted(() => {
  const mockSendNotification = vi.fn().mockResolvedValue(undefined);
  return { mockSendNotification };
});

vi.mock("../../src/notifications/telegram.js", () => ({
  sendNotification: mockSendNotification,
}));

import {
  createTelegramClient,
  fetchResaleStarGifts,
  fetchCatalogStarGifts,
} from "../../src/marketplaces/telegram-stars/client.js";

describe("Marketplaces: Telegram Client Wrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("createTelegramClient should instantiate TelegramClient", () => {
    const client = createTelegramClient("");
    expect(client).toBeDefined();
    expect(client.apiId).toBe(12345678);
  });

  it("fetchResaleStarGifts should return page with gifts and nextOffset", async () => {
    const mockClient = {
      invoke: vi.fn().mockResolvedValueOnce({
        gifts: [{ slug: "gift-1" }],
        nextOffset: "next-123",
      }),
    } as any;

    const page = await fetchResaleStarGifts(mockClient, "gift-100", "", 50);

    expect(page.gifts).toEqual([{ slug: "gift-1" }]);
    expect(page.nextOffset).toBe("next-123");
  });

  it("fetchResaleStarGifts should handle missing fields gracefully", async () => {
    const mockClient = {
      invoke: vi.fn().mockResolvedValueOnce({}),
    } as any;

    const page = await fetchResaleStarGifts(mockClient, "gift-100", "", 50);

    expect(page.gifts).toEqual([]);
    expect(page.nextOffset).toBe("");
  });

  it("fetchResaleStarGifts should handle FLOOD_WAIT and retry successfully", async () => {
    vi.useFakeTimers();

    const mockClient = {
      invoke: vi
        .fn()
        .mockRejectedValueOnce({
          errorMessage: "FLOOD_WAIT_20",
          seconds: 20,
        })
        .mockResolvedValueOnce({
          gifts: [{ slug: "gift-retry" }],
          nextOffset: "",
        }),
    } as any;

    const fetchPromise = fetchResaleStarGifts(mockClient, "gift-100", "", 50);

    // Fast-forward 25 seconds for FLOOD_WAIT cooldown
    await vi.advanceTimersByTimeAsync(25000);

    const page = await fetchPromise;

    expect(page.gifts).toEqual([{ slug: "gift-retry" }]);
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.stringContaining("FLOOD_WAIT 20s"),
    );
    expect(mockClient.invoke).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it("fetchResaleStarGifts should rethrow non-flood errors", async () => {
    const mockClient = {
      invoke: vi.fn().mockRejectedValueOnce(new Error("NETWORK_DOWN")),
    } as any;

    await expect(
      fetchResaleStarGifts(mockClient, "gift-100", "", 50),
    ).rejects.toThrow("NETWORK_DOWN");
  });

  it("fetchCatalogStarGifts should return gifts from catalog request", async () => {
    const mockClient = {
      invoke: vi.fn().mockResolvedValueOnce({
        gifts: [{ id: "gift-cat-1" }, { id: "gift-cat-2" }],
      }),
    } as any;

    const catalog = await fetchCatalogStarGifts(mockClient);
    expect(catalog).toHaveLength(2);
  });
});
