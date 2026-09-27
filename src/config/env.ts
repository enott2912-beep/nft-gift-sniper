import "dotenv/config";
import { z } from "zod";

export function booleanFromEnv(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off", ""].includes(normalized)) return false;
  }
  return Boolean(value);
}

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).optional().default("production"),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),

    TELEGRAM_API_ID: z.coerce.number().int().positive(),
    TELEGRAM_API_HASH: z.string().min(1),
    TELEGRAM_SESSION_STRING: z.string().optional().default(""),

    TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
    TELEGRAM_CHAT_ID: z.string().optional().default(""),

    POSTGRES_PASSWORD: z.string().min(1, "POSTGRES_PASSWORD is required (set a strong password in .env)"),
    REDIS_PASSWORD: z.string().min(1, "REDIS_PASSWORD is required (set a strong password in .env)"),

    BUYER_ENABLED: z.preprocess(booleanFromEnv, z.boolean()).default(false),
    BUYER_QUEUE_NAME: z.string().optional().default("buyer-purchases"),

    MAX_STARS_PER_PURCHASE: z.coerce.number().int().positive().optional(),
    MAX_STARS_PER_DAY: z.coerce.number().int().positive().optional(),
    MAX_PURCHASES_PER_HOUR: z.coerce.number().int().positive().default(10),

    POLL_INTERVAL_MS: z.coerce.number().int().positive().default(10000),
    DEDUP_TTL_SECONDS: z.coerce.number().int().positive().default(7200),
    MAX_FLOOR_AGE_MS: z.coerce.number().int().positive().default(7200000),
    MIN_FLOOR_SAMPLE_SIZE: z.coerce.number().int().positive().default(3),
    RESALE_COMMISSION_PERMILLE: z.coerce.number().int().min(0).max(1000).optional(),
    SWEEP_WATCHDOG_MAX_SILENCE_MS: z.coerce.number().int().positive().default(1800000),
    WATCHDOG_FATAL_RESTART_DELAY_MS: z.coerce.number().int().nonnegative().default(300000),

    METRICS_ENABLED: z.preprocess(booleanFromEnv, z.boolean()).default(true),
    METRICS_PORT: z.coerce.number().int().positive().default(9464),

    PROMETHEUS_PORT: z.coerce.number().int().min(1).max(65535).default(9090),
    GRAFANA_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    GRAFANA_ADMIN_USER: z.string().min(1).default("admin"),
    GRAFANA_ADMIN_PASSWORD: z.string().min(1).default("change-me-strong-grafana-password"),
  })
  .superRefine((data, ctx) => {
    const isProd = data.NODE_ENV === "production";
    const minLen = isProd ? 16 : 8;
    for (const key of ["POSTGRES_PASSWORD", "REDIS_PASSWORD"] as const) {
      const value = data[key] as string;
      if (value.length < minLen) {
        ctx.addIssue({
          code: z.ZodIssueCode.too_small,
          minimum: minLen,
          type: "string",
          inclusive: true,
          path: [key],
          message: `${key} must be at least ${minLen} characters in ${data.NODE_ENV} (got ${value.length})`,
        });
      }
      if (value === "change-me-strong" || value === "sniper" || value === "password") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} must not use placeholder/default value`,
        });
      }
    }
    if (isProd) {
      const hasPassword = data.REDIS_URL.includes("@") && data.REDIS_URL.includes("redis://:");
      if (!hasPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["REDIS_URL"],
          message: "REDIS_URL must contain password in production (redis://:<REDIS_PASSWORD>@...)",
        });
      }
    }
  });

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

if (
  parsed.data.GRAFANA_ADMIN_PASSWORD === "change-me-strong-grafana-password" ||
  parsed.data.GRAFANA_ADMIN_PASSWORD === "admin"
) {
  console.warn(
    "WARNING: GRAFANA_ADMIN_PASSWORD uses a placeholder value. " +
      "Do not expose Grafana publicly until a strong password is set.",
  );
}
