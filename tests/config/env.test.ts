import { describe, it, expect } from "vitest";
import { booleanFromEnv, EnvSchema } from "../../src/config/env.js";

describe("Config: booleanFromEnv", () => {
  it("should handle boolean literals correctly", () => {
    expect(booleanFromEnv(true)).toBe(true);
    expect(booleanFromEnv(false)).toBe(false);
  });

  it("should parse truthy string values", () => {
    expect(booleanFromEnv("true")).toBe(true);
    expect(booleanFromEnv("True")).toBe(true);
    expect(booleanFromEnv("TRUE")).toBe(true);
    expect(booleanFromEnv("1")).toBe(true);
    expect(booleanFromEnv("yes")).toBe(true);
    expect(booleanFromEnv("YES")).toBe(true);
    expect(booleanFromEnv("on")).toBe(true);
    expect(booleanFromEnv("  true  ")).toBe(true);
  });

  it("should parse falsy string values — NEVER coercing 'false' to true", () => {
    expect(booleanFromEnv("false")).toBe(false);
    expect(booleanFromEnv("False")).toBe(false);
    expect(booleanFromEnv("FALSE")).toBe(false);
    expect(booleanFromEnv("0")).toBe(false);
    expect(booleanFromEnv("no")).toBe(false);
    expect(booleanFromEnv("off")).toBe(false);
    expect(booleanFromEnv("")).toBe(false);
    expect(booleanFromEnv("   ")).toBe(false);
  });

  it("should handle other truthy or falsy values fallback", () => {
    expect(booleanFromEnv(0)).toBe(false);
    expect(booleanFromEnv(1)).toBe(true);
    expect(booleanFromEnv(null)).toBe(false);
    expect(booleanFromEnv(undefined)).toBe(false);
  });
});

describe("Config: EnvSchema", () => {
  const baseValidEnv = {
    NODE_ENV: "test",
    DATABASE_URL: "postgres://sniper:secretpass12345@localhost:5432/nft_sniper",
    REDIS_URL: "redis://:secretpass12345@localhost:6379",
    POSTGRES_PASSWORD: "secretpass12345",
    REDIS_PASSWORD: "secretpass12345",
    TELEGRAM_API_ID: "12345",
    TELEGRAM_API_HASH: "mock_api_hash_123",
  };

  it("should validate a proper configuration successfully", () => {
    const parsed = EnvSchema.safeParse(baseValidEnv);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.BUYER_ENABLED).toBe(false);
      expect(parsed.data.MAX_PURCHASES_PER_HOUR).toBe(10);
      expect(parsed.data.DEDUP_TTL_SECONDS).toBe(7200);
    }
  });

  it("should reject when required fields are missing", () => {
    const invalidEnv = { ...baseValidEnv, DATABASE_URL: undefined };
    const parsed = EnvSchema.safeParse(invalidEnv);
    expect(parsed.success).toBe(false);
  });

  it("should reject weak/placeholder passwords", () => {
    for (const weak of ["change-me-strong", "sniper", "password"]) {
      const parsed = EnvSchema.safeParse({
        ...baseValidEnv,
        POSTGRES_PASSWORD: weak,
      });
      expect(parsed.success).toBe(false);
    }
  });

  it("should reject passwords shorter than 8 chars in test/development", () => {
    const parsed = EnvSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "development",
      POSTGRES_PASSWORD: "short",
    });
    expect(parsed.success).toBe(false);
  });

  it("should reject passwords shorter than 16 chars in production", () => {
    const parsed = EnvSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "production",
      POSTGRES_PASSWORD: "eightchr",
      REDIS_PASSWORD: "eightchr",
    });
    expect(parsed.success).toBe(false);
  });

  it("should require password in REDIS_URL when in production", () => {
    const parsed = EnvSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "production",
      POSTGRES_PASSWORD: "super_strong_password_123456",
      REDIS_PASSWORD: "super_strong_password_123456",
      REDIS_URL: "redis://localhost:6379",
    });
    expect(parsed.success).toBe(false);
  });

  it("should parse BUYER_ENABLED from string correctly", () => {
    const parsedFalse = EnvSchema.safeParse({
      ...baseValidEnv,
      BUYER_ENABLED: "false",
    });
    expect(parsedFalse.success).toBe(true);
    if (parsedFalse.success) {
      expect(parsedFalse.data.BUYER_ENABLED).toBe(false);
    }

    const parsedTrue = EnvSchema.safeParse({
      ...baseValidEnv,
      BUYER_ENABLED: "true",
    });
    expect(parsedTrue.success).toBe(true);
    if (parsedTrue.success) {
      expect(parsedTrue.data.BUYER_ENABLED).toBe(true);
    }
  });

  it("should default monitoring vars and accept explicit overrides", () => {
    const parsedDefaults = EnvSchema.safeParse(baseValidEnv);
    expect(parsedDefaults.success).toBe(true);
    if (parsedDefaults.success) {
      expect(parsedDefaults.data.METRICS_ENABLED).toBe(true);
      expect(parsedDefaults.data.METRICS_PORT).toBe(9464);
      expect(parsedDefaults.data.PROMETHEUS_PORT).toBe(9090);
      expect(parsedDefaults.data.GRAFANA_PORT).toBe(3000);
      expect(parsedDefaults.data.GRAFANA_ADMIN_USER).toBe("admin");
    }

    const parsedOverride = EnvSchema.safeParse({
      ...baseValidEnv,
      METRICS_ENABLED: "false",
      METRICS_PORT: "9465",
      PROMETHEUS_PORT: "9091",
      GRAFANA_PORT: "3001",
      GRAFANA_ADMIN_USER: "ops",
      GRAFANA_ADMIN_PASSWORD: "strong-password-here",
    });
    expect(parsedOverride.success).toBe(true);
    if (parsedOverride.success) {
      expect(parsedOverride.data.METRICS_ENABLED).toBe(false);
      expect(parsedOverride.data.METRICS_PORT).toBe(9465);
      expect(parsedOverride.data.PROMETHEUS_PORT).toBe(9091);
      expect(parsedOverride.data.GRAFANA_PORT).toBe(3001);
      expect(parsedOverride.data.GRAFANA_ADMIN_USER).toBe("ops");
    }
  });

  it("should reject out-of-range monitoring ports", () => {
    const parsed = EnvSchema.safeParse({
      ...baseValidEnv,
      PROMETHEUS_PORT: "99999",
    });
    expect(parsed.success).toBe(false);
  });
});
