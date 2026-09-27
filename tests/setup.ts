import { vi } from "vitest";

// Setup default test environment variables before modules are imported

process.env.NODE_ENV = "test";
process.env.POSTGRES_PASSWORD = "test_postgres_password_123";
process.env.REDIS_PASSWORD = "test_redis_password_123";
process.env.DATABASE_URL = "postgres://sniper:test_postgres_password_123@localhost:5432/nft_sniper";
process.env.REDIS_URL = "redis://:test_redis_password_123@localhost:6379";
process.env.TELEGRAM_API_ID = "12345678";
process.env.TELEGRAM_API_HASH = "mock_telegram_api_hash_12345678";
process.env.TELEGRAM_SESSION_STRING = "";
process.env.TELEGRAM_BOT_TOKEN = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11";
process.env.TELEGRAM_CHAT_ID = "123456789";

process.env.BUYER_ENABLED = "false";
process.env.BUYER_QUEUE_NAME = "buyer-purchases-test";
process.env.MAX_STARS_PER_PURCHASE = "500";
process.env.MAX_STARS_PER_DAY = "5000";
process.env.MAX_PURCHASES_PER_HOUR = "10";
process.env.POLL_INTERVAL_MS = "10000";
process.env.DEDUP_TTL_SECONDS = "3600";
process.env.MAX_FLOOR_AGE_MS = "7200000";
process.env.MIN_FLOOR_SAMPLE_SIZE = "3";
process.env.RESALE_COMMISSION_PERMILLE = "800";
process.env.SWEEP_WATCHDOG_MAX_SILENCE_MS = "1800000";
process.env.WATCHDOG_FATAL_RESTART_DELAY_MS = "300000";

// Global mock for ioredis to prevent unhandled connection errors in tests
vi.mock("ioredis", () => {
  const MockRedis = vi.fn(function () {
    return {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue("OK"),
      del: vi.fn().mockResolvedValue(1),
      exists: vi.fn().mockResolvedValue(0),
      ping: vi.fn().mockResolvedValue("PONG"),
      quit: vi.fn().mockResolvedValue("OK"),
      multi: vi.fn(() => ({
        incrby: vi.fn().mockReturnThis(),
        expire: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([]),
      })),
      on: vi.fn(),
      status: "ready",
    };
  });
  return { Redis: MockRedis, default: MockRedis };
});
