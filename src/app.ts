import pino from "pino";
import { env } from "./config/env.js";
import { closeRedis } from "./redis/client.js";
import { closeQueue } from "./redis/queues.js";
import { createPurchaseWorker } from "./buyer/purchase-worker.js";
import { closeDb } from "./db/client.js";

const logger = pino({ name: "app" });

async function main(): Promise<void> {
  if (!env.BUYER_ENABLED) {
    logger.info(
      "NFT Gift Sniper is configured for Telegram Stars read-only monitoring (BUYER_ENABLED=false)",
    );
    return;
  }

  logger.info(
    "Starting NFT Gift Sniper purchase worker (BUYER_ENABLED=true)",
  );

  const worker = await createPurchaseWorker();

  const shutdown = async () => {
    logger.info("Stopping app");
    await worker.close();
    await closeQueue();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await new Promise<void>(() => {});
}

await main();