import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockEnv,
  mockPurchaseResaleGift,
  mockWithPurchaseLock,
  mockSendNotification,
  mockNotifyFatalAndExit,
  mockIsFatalRpcError,
  workerInstances,
} = vi.hoisted(() => {
  const mockEnv = {
    BUYER_ENABLED: false,
    BUYER_QUEUE_NAME: "test-buyer-queue",
  };
  const mockPurchaseResaleGift = vi.fn();
  const mockWithPurchaseLock = vi.fn(async (fn: () => Promise<unknown>) => fn());
  const mockSendNotification = vi.fn().mockResolvedValue(undefined);
  const mockNotifyFatalAndExit = vi.fn().mockResolvedValue(undefined);
  const mockIsFatalRpcError = vi.fn((err: any) =>
    typeof err?.message === "string" ? err.message.includes("SESSION_REVOKED") : false,
  );

  const workerInstances: any[] = [];

  return {
    mockEnv,
    mockPurchaseResaleGift,
    mockWithPurchaseLock,
    mockSendNotification,
    mockNotifyFatalAndExit,
    mockIsFatalRpcError,
    workerInstances,
  };
});

vi.mock("bullmq", () => {
  return {
    Worker: vi.fn(function (queueName: string, processor: any, opts: any) {
      const listeners: Record<string, Function[]> = {};
      const worker = {
        queueName,
        processor,
        opts,
        on: vi.fn((event: string, cb: Function) => {
          listeners[event] = listeners[event] || [];
          listeners[event].push(cb);
          return worker;
        }),
        emit: (event: string, ...args: any[]) => {
          for (const cb of listeners[event] || []) {
            cb(...args);
          }
        },
      };
      workerInstances.push(worker);
      return worker;
    }),
  };
});

vi.mock("../../src/config/env.js", () => ({
  env: mockEnv,
}));

vi.mock("../../src/buyer/stars-buyer.js", () => ({
  purchaseResaleGift: mockPurchaseResaleGift,
}));

vi.mock("../../src/risk/risk-manager.js", () => ({
  withPurchaseLock: mockWithPurchaseLock,
  RiskRejectionError: class RiskRejectionError extends Error {},
}));

vi.mock("../../src/notifications/telegram.js", () => ({
  sendNotification: mockSendNotification,
  giftUrl: vi.fn((slug: string) => `https://t.me/nft/${slug}`),
}));

vi.mock("../../src/watchdog.js", () => ({
  describeFatalError: vi.fn((err: any) => String(err)),
  isFatalRpcError: mockIsFatalRpcError,
  notifyFatalAndExit: mockNotifyFatalAndExit,
}));

import { createPurchaseWorker } from "../../src/buyer/purchase-worker.js";

describe("Buyer: purchase-worker", () => {
  const mockClient = {} as any;

  beforeEach(() => {
    vi.clearAllMocks();
    workerInstances.length = 0;
    mockEnv.BUYER_ENABLED = false;
  });

  it("DEFENSE-IN-DEPTH: should throw immediately when BUYER_ENABLED is false", async () => {
    mockEnv.BUYER_ENABLED = false;

    await expect(createPurchaseWorker(mockClient)).rejects.toThrow(
      "Buyer disabled (BUYER_ENABLED=false)",
    );
  });

  it("should create worker with concurrency: 1 when enabled", async () => {
    mockEnv.BUYER_ENABLED = true;

    const worker = await createPurchaseWorker(mockClient);

    expect(worker).toBeDefined();
    expect(workerInstances).toHaveLength(1);
    expect(workerInstances[0].opts.concurrency).toBe(1);
  });

  it("should process job through withPurchaseLock and send notification", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockPurchaseResaleGift.mockResolvedValueOnce({ id: "purchase-1" });

    await createPurchaseWorker(mockClient);
    const worker = workerInstances[0];

    const mockJob = {
      data: {
        slug: "slug-1",
        expectedPriceStars: 500,
      },
    };

    await worker.processor(mockJob);

    expect(mockWithPurchaseLock).toHaveBeenCalledOnce();
    expect(mockPurchaseResaleGift).toHaveBeenCalledWith(
      mockClient,
      "slug-1",
      500,
    );
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.stringContaining("Purchase completed: slug-1 for 500 stars"),
    );
  });

  it("should trigger notifyFatalAndExit on fatal RPC error in processor", async () => {
    mockEnv.BUYER_ENABLED = true;
    mockPurchaseResaleGift.mockRejectedValueOnce(new Error("SESSION_REVOKED"));

    await createPurchaseWorker(mockClient);
    const worker = workerInstances[0];

    const mockJob = {
      data: {
        slug: "slug-fatal",
        expectedPriceStars: 500,
      },
    };

    await expect(worker.processor(mockJob)).rejects.toThrow("SESSION_REVOKED");
    expect(mockNotifyFatalAndExit).toHaveBeenCalledWith(
      expect.stringContaining("Fatal RPC error in buyer"),
    );
  });

  it("should log on completed event", () => {
    mockEnv.BUYER_ENABLED = true;
    createPurchaseWorker(mockClient);
    const worker = workerInstances[0];

    expect(() => {
      worker.emit("completed", { data: { slug: "slug-ok", expectedPriceStars: 200 } });
    }).not.toThrow();
  });

  it("should notify on failed event", () => {
    mockEnv.BUYER_ENABLED = true;
    createPurchaseWorker(mockClient);
    const worker = workerInstances[0];

    const mockJob = {
      data: {
        slug: "failed-slug",
        expectedPriceStars: 500,
      },
    };

    worker.emit("failed", mockJob, new Error("Insufficient Stars"));

    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.stringContaining("Purchase skipped: failed-slug — Insufficient Stars"),
    );
  });

  it("should trigger notifyFatalAndExit on failed event if error is fatal RPC error", () => {
    mockEnv.BUYER_ENABLED = true;
    createPurchaseWorker(mockClient);
    const worker = workerInstances[0];

    const mockJob = {
      data: {
        slug: "failed-fatal-slug",
        expectedPriceStars: 500,
      },
    };

    worker.emit("failed", mockJob, new Error("SESSION_REVOKED"));

    expect(mockNotifyFatalAndExit).toHaveBeenCalledWith(
      expect.stringContaining("Fatal RPC error in buyer job"),
    );
  });

  it("should handle error event with fatal and non-fatal errors", () => {
    mockEnv.BUYER_ENABLED = true;
    createPurchaseWorker(mockClient);
    const worker = workerInstances[0];

    // Non-fatal error
    expect(() => {
      worker.emit("error", new Error("Redis connection dropped"));
    }).not.toThrow();

    // Fatal error
    worker.emit("error", new Error("SESSION_REVOKED"));
    expect(mockNotifyFatalAndExit).toHaveBeenCalledWith(
      expect.stringContaining("Fatal RPC error in purchase worker"),
    );
  });
});
