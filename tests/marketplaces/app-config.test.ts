import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockEnv } = vi.hoisted(() => {
  const mockEnv = {
    RESALE_COMMISSION_PERMILLE: undefined as number | undefined,
  };
  return { mockEnv };
});

vi.mock("../../src/config/env.js", () => ({
  env: mockEnv,
}));

vi.mock("../../src/watchdog.js", () => ({
  isFatalRpcError: vi.fn((err: any) => err?.message === "SESSION_REVOKED"),
}));

import {
  getResaleCommissionPermille,
  getCommissionRate,
  _resetCachedCommissionPermille,
} from "../../src/marketplaces/telegram-stars/app-config.js";

describe("Marketplaces: app-config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetCachedCommissionPermille();
    mockEnv.RESALE_COMMISSION_PERMILLE = undefined;
  });

  it("should extract commission permille from Telegram AppConfig", async () => {
    const mockClient = {
      invoke: vi.fn().mockResolvedValueOnce({
        className: "help.AppConfig",
        config: {
          className: "JsonObject",
          value: [
            {
              key: "stars_stargift_resale_commission_permille",
              value: { className: "JsonNumber", value: 850 },
            },
          ],
        },
      }),
    } as any;

    const permille = await getResaleCommissionPermille(mockClient);
    expect(permille).toBe(850);

    // CRITICAL: commission rate is Telegram's fee: (1000 - 850) / 1000 = 0.15 (15%)
    // NOT 0.85!
    const rate = getCommissionRate();
    expect(rate).toBeCloseTo(0.15, 4);
  });

  it("should fallback to default 800 when AppConfig has no commission key", async () => {
    const mockClient = {
      invoke: vi.fn().mockResolvedValueOnce({
        className: "help.AppConfig",
        config: {
          className: "JsonObject",
          value: [],
        },
      }),
    } as any;

    const permille = await getResaleCommissionPermille(mockClient);
    expect(permille).toBe(800);
    // Rate: 1 - 800/1000 = 0.20
    expect(getCommissionRate()).toBeCloseTo(0.20, 4);
  });

  it("should fallback to env.RESALE_COMMISSION_PERMILLE if RPC fails", async () => {
    mockEnv.RESALE_COMMISSION_PERMILLE = 750;
    const mockClient = {
      invoke: vi.fn().mockRejectedValueOnce(new Error("RPC_TIMEOUT")),
    } as any;

    const permille = await getResaleCommissionPermille(mockClient);
    expect(permille).toBe(750);
    expect(getCommissionRate()).toBeCloseTo(0.25, 4);
  });

  it("should propagate fatal RPC errors", async () => {
    const mockClient = {
      invoke: vi.fn().mockRejectedValueOnce(new Error("SESSION_REVOKED")),
    } as any;

    await expect(getResaleCommissionPermille(mockClient)).rejects.toThrow(
      "SESSION_REVOKED",
    );
  });
});
