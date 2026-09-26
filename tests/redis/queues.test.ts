import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockQueueInstance, mockEnv } = vi.hoisted(() => {
  const mockQueueInstance = {
    add: vi.fn().mockResolvedValue({ id: "job-12345" }),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const mockEnv = {
    BUYER_ENABLED: false,
    BUYER_QUEUE_NAME: "test-queue",
  };
  return { mockQueueInstance, mockEnv };
});

vi.mock("bullmq", () => {
  return {
    Queue: vi.fn(function () {
      return mockQueueInstance;
    }),
  };
});

vi.mock("../../src/redis/client.js", () => ({
  redis: {},
  closeRedis: vi.fn(),
}));

vi.mock("../../src/config/env.js", () => ({
  env: mockEnv,
}));

import { enqueuePurchase, closeQueue } from "../../src/redis/queues.js";

describe("Redis: queues & purchase gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.BUYER_ENABLED = false;
  });

  it("should return null and NOT add job when BUYER_ENABLED is false", async () => {
    mockEnv.BUYER_ENABLED = false;

    const result = await enqueuePurchase("test-slug", 500);

    expect(result).toBeNull();
    expect(mockQueueInstance.add).not.toHaveBeenCalled();
  });

  it("should enqueue purchase job when BUYER_ENABLED is true", async () => {
    mockEnv.BUYER_ENABLED = true;

    const result = await enqueuePurchase("test-slug", 500);

    expect(result).toBe("job-12345");
    expect(mockQueueInstance.add).toHaveBeenCalledWith(
      "purchase",
      { slug: "test-slug", expectedPriceStars: 500 },
      {
        jobId: "purchase-test-slug",
        removeOnComplete: true,
        removeOnFail: 100,
      },
    );
  });

  it("should close queue properly", async () => {
    await closeQueue();
    expect(mockQueueInstance.close).toHaveBeenCalledOnce();
  });
});
