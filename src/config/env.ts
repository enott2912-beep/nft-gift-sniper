import "dotenv/config";
import { z } from "zod";

function booleanFromEnv(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off", ""].includes(normalized)) return false;
  }
  return Boolean(value);
}

const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  TELEGRAM_API_ID: z.coerce.number().int().positive(),
  TELEGRAM_API_HASH: z.string().min(1),
  TELEGRAM_SESSION_STRING: z.string().optional().default(""),

  TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
  TELEGRAM_CHAT_ID: z.string().optional().default(""),

  BUYER_ENABLED: z.preprocess(booleanFromEnv, z.boolean()).default(false),
  BUYER_QUEUE_NAME: z.string().optional().default("buyer-purchases"),

  MAX_STARS_PER_PURCHASE: z.coerce.number().int().positive().default(100),
  MAX_STARS_PER_DAY: z.coerce.number().int().positive().default(500),
  MAX_PURCHASES_PER_HOUR: z.coerce.number().int().positive().default(10),

  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1500),
  DEDUP_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  MAX_FLOOR_AGE_MS: z.coerce.number().int().positive().default(3600000),
  RESALE_COMMISSION_PERMILLE: z.coerce.number().int().min(0).max(1000).optional(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
