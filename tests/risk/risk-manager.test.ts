import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMockRedis } from "../mocks/redis.js";

const { redisMock, multiMock } = vi.hoisted(() => {
  const store = new Map<string, string>();

  const multiMock = {
    incrby: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([["ok", 1], ["ok", 1]]),
  };

  const redisMock = {
    store,
    get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: vi.fn((key: string, value: string, ...args: unknown[]) => {
      const nxIndex = args.indexOf("NX");
      if (nxIndex !== -1 && store.has(key)) {
        return Promise.resolve(null);
      }
      store.set(key, String(value));
      return Promise.resolve("OK");
    }),
    del: vi.fn((key: string) => {
      const existed = store.delete(key);
      return Promise.resolve(existed ? 1 : 0);
    }),
    multi: vi.fn(() => multiMock),
    quit: vi.fn().mockResolvedValue("OK"),
    reset: () => {
      store.clear();
      vi.clearAllMocks();
    },
  };

  return { redisMock, multiMock };
});

vi.mock("../../src/redis/client.js", () => ({
  redis: redisMock,
  closeRedis: vi.fn(),
}));

// Mock env with specific limits
vi.mock("../../src/config/env.js", () => ({
  env: {
    MAX_STARS_PER_PURCHASE: 500,
    MAX_STARS_PER_DAY: 2000,
    MAX_PURCHASES_PER_HOUR: 5,
  },
}));

import {
  assertWithinPerPurchaseLimit,
  assertWithinPerDayLimit,
  assertWithinPurchasesPerHour,
  assertCanPurchase,
  recordSpend,
  withPurchaseLock,
  RiskRejectionError,
} from "../../src/risk/risk-manager.js";

describe("Risk Manager: assertWithinPerPurchaseLimit", () => {
  it("should allow purchase within per-purchase limit", async () => {
    await expect(assertWithinPerPurchaseLimit(500)).resolves.toBeUndefined();
    await expect(assertWithinPerPurchaseLimit(100)).resolves.toBeUndefined();
  });

  it("should reject purchase exceeding per-purchase limit", async () => {
    await expect(assertWithinPerPurchaseLimit(501)).rejects.toThrow(
      RiskRejectionError,
    );
    await expect(assertWithinPerPurchaseLimit(1000)).rejects.toThrow(
      /exceeds MAX_STARS_PER_PURCHASE/,
    );
  });
});

describe("Risk Manager: assertWithinPerDayLimit", () => {
  beforeEach(() => {
    redisMock.reset();
  });

  it("should allow purchase when daily spend plus price is within limit", async () => {
    redisMock.get.mockResolvedValueOnce("1000"); // 1000 + 500 = 1500 <= 2000
    await expect(assertWithinPerDayLimit(500)).resolves.toBeUndefined();
  });

  it("should reject purchase when daily spend plus price exceeds limit", async () => {
    redisMock.get.mockResolvedValue("1800"); // 1800 + 300 = 2100 > 2000
    await expect(assertWithinPerDayLimit(300)).rejects.toThrow(
      RiskRejectionError,
    );
    await expect(assertWithinPerDayLimit(300)).rejects.toThrow(
      /would exceed MAX_STARS_PER_DAY/,
    );
  });

  it("should handle null current daily spend as 0", async () => {
    redisMock.get.mockResolvedValue(null);
    await expect(assertWithinPerDayLimit(2000)).resolves.toBeUndefined();
  });
});

describe("Risk Manager: assertWithinPurchasesPerHour", () => {
  beforeEach(() => {
    redisMock.reset();
  });

  it("should allow purchase when hourly count is below limit", async () => {
    redisMock.get.mockResolvedValue("4"); // 4 < 5
    await expect(assertWithinPurchasesPerHour()).resolves.toBeUndefined();
  });

  it("should reject purchase when hourly count reaches limit", async () => {
    redisMock.get.mockResolvedValue("5"); // 5 >= 5
    await expect(assertWithinPurchasesPerHour()).rejects.toThrow(
      RiskRejectionError,
    );
    await expect(assertWithinPurchasesPerHour()).rejects.toThrow(
      /already at MAX_PURCHASES_PER_HOUR/,
    );
  });
});

describe("Risk Manager: assertCanPurchase", () => {
  beforeEach(() => {
    redisMock.reset();
  });

  it("should pass when all checks succeed", async () => {
    redisMock.get.mockResolvedValueOnce("500"); // day limit ok
    redisMock.get.mockResolvedValueOnce("2"); // hour limit ok
    await expect(assertCanPurchase(300)).resolves.toBeUndefined();
  });

  it("should fail if any check fails", async () => {
    await expect(assertCanPurchase(600)).rejects.toThrow(RiskRejectionError); // per purchase limit failed
  });
});

describe("Risk Manager: recordSpend", () => {
  beforeEach(() => {
    redisMock.reset();
  });

  it("should atomically record spend in redis multi transaction", async () => {
    await recordSpend(250);

    expect(redisMock.multi).toHaveBeenCalledOnce();
    expect(multiMock.incrby).toHaveBeenCalledWith(expect.stringMatching(/^risk:day:/), 250);
    expect(multiMock.incrby).toHaveBeenCalledWith(expect.stringMatching(/^risk:hour:/), 1);
    expect(multiMock.expire).toHaveBeenCalledTimes(2);
    expect(multiMock.exec).toHaveBeenCalledOnce();
  });
});

describe("Risk Manager: withPurchaseLock", () => {
  beforeEach(() => {
    redisMock.reset();
  });

  it("should acquire lock, run callback, and release lock", async () => {
    let executed = false;
    const result = await withPurchaseLock(async () => {
      executed = true;
      expect(redisMock.store.get("buyer:purchase-lock")).toBe("1");
      return "SUCCESS";
    });

    expect(executed).toBe(true);
    expect(result).toBe("SUCCESS");
    expect(redisMock.del).toHaveBeenCalledWith("buyer:purchase-lock");
    expect(redisMock.store.has("buyer:purchase-lock")).toBe(false);
  });

  it("should release lock even if callback throws", async () => {
    await expect(
      withPurchaseLock(async () => {
        throw new Error("Job failed internally");
      }),
    ).rejects.toThrow("Job failed internally");

    expect(redisMock.del).toHaveBeenCalledWith("buyer:purchase-lock");
    expect(redisMock.store.has("buyer:purchase-lock")).toBe(false);
  });

  it("should reject if lock is already held", async () => {
    redisMock.store.set("buyer:purchase-lock", "1");

    await expect(
      withPurchaseLock(async () => {
        return "SHOULD_NOT_RUN";
      }),
    ).rejects.toThrow(RiskRejectionError);

    await expect(
      withPurchaseLock(async () => {
        return "SHOULD_NOT_RUN";
      }),
    ).rejects.toThrow(/Another purchase is in progress/);
  });
});
