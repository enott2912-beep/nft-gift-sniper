import { eq, sql } from "drizzle-orm";
import { db, closeDb } from "../db/client.js";
import { listings } from "../db/schema/index.js";
import { sendNotification, giftUrl } from "../notifications/telegram.js";
import { env } from "../config/env.js";

async function main(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.error("TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not configured");
    process.exit(1);
  }

  const [row] = await db
    .select()
    .from(listings)
    .where(eq(listings.status, "active"))
    .orderBy(sql`random()`)
    .limit(1);

  if (!row) {
    console.error("No active listings found");
    await closeDb();
    process.exit(1);
  }

  const message = [
    "🎁 Test notification — random gift",
    `Gift: ${row.slug} (${row.title ?? "N/A"})`,
    `Price: ${row.resalePriceStars} stars`,
    `🔗 View gift: ${giftUrl(row.slug)}`,
  ].join("\n");

  await sendNotification(message);
  console.log(`Sent test notification for ${row.slug} — ${giftUrl(row.slug)}`);

  await closeDb();
  process.exit(0);
}

await main();