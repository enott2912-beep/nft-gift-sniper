import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  MARKETAPP_API_TOKEN: z.string().min(1),
  GETGEMS_API_KEY: z.string().optional().default(""),

  WALLET_MNEMONIC: z
    .string()
    .min(1, "WALLET_MNEMONIC is required")
    .transform((s) => s.trim().split(/\s+/)),

  TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
  TELEGRAM_CHAT_ID: z.string().optional().default(""),

  MAX_TON_PER_PURCHASE: z.coerce.number().positive().default(100),
  MAX_TON_PER_DAY: z.coerce.number().positive().default(500),
  MAX_PURCHASES_PER_HOUR: z.coerce.number().int().positive().default(10),
  MIN_WALLET_RESERVE_TON: z.coerce.number().nonnegative().default(5),

  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1500),
  DEDUP_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;