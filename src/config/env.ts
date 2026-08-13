import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  TELEGRAM_API_ID: z.coerce.number().int().positive(),
  TELEGRAM_API_HASH: z.string().min(1),
  TELEGRAM_SESSION_STRING: z.string().optional().default(""),

  TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
  TELEGRAM_CHAT_ID: z.string().optional().default(""),

  MAX_STARS_PER_PURCHASE: z.coerce.number().int().positive().default(100),
  MAX_STARS_PER_DAY: z.coerce.number().int().positive().default(500),
  MAX_PURCHASES_PER_HOUR: z.coerce.number().int().positive().default(10),

  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1500),
  DEDUP_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  RESALE_COMMISSION_PERMILLE: z.coerce.number().int().min(0).max(1000).optional(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
