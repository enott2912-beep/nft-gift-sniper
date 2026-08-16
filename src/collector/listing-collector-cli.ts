import pino from "pino";
import { createTelegramClient } from "../marketplaces/telegram-stars/client.js";
import { closeRedis } from "../redis/client.js";
import { closeDb } from "../db/client.js";
import {
  createCollectorSession,
  runCollectorLoop,
} from "./listing-collector.js";

const logger = pino({ name: "listing-collector" });

async function main(): Promise<void> {
  logger.info("Starting read-only Telegram Stars collector");

  const client = createTelegramClient();
  await client.connect();

  process.on("SIGINT", async () => {
    logger.info("Stopping collector");
    await client.disconnect();
    await closeRedis();
    await closeDb();
    process.exit(0);
  });

  try {
    const commissionRate = await createCollectorSession(client);
    await runCollectorLoop(client, commissionRate);
  } finally {
    await client.disconnect();
  }
}

await main();