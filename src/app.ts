import pino from "pino";
import { env } from "./config/env.js";
import { closeRedis } from "./redis/client.js";
import { closeQueue } from "./redis/queues.js";
import { createPurchaseWorker } from "./buyer/purchase-worker.js";
import { closeDb } from "./db/client.js";
import { createTelegramClient } from "./marketplaces/telegram-stars/client.js";
import {
  createCollectorSession,
  runCollectorLoop,
} from "./collector/listing-collector.js";
import { notifyFatalAndExit, startSweepWatchdog } from "./watchdog.js";

const logger = pino({ name: "app" });

async function main(): Promise<void> {
  const client = createTelegramClient();
  await client.connect();
  logger.info("MTProto client connected");

  const commissionRate = await createCollectorSession(client);

  startSweepWatchdog();

  const collectorLoop = runCollectorLoop(client, commissionRate).catch(
    async (error) => {
      logger.error({ err: error }, "Collector loop terminated");
      await notifyFatalAndExit("Collector loop terminated unexpectedly");
    },
  );

  if (env.BUYER_ENABLED) {
    const worker = await createPurchaseWorker(client);
    logger.info("Purchase worker started");

    worker.on("closed", () => {
      logger.warn("Purchase worker closed");
    });
  } else {
    logger.info(
      "Purchase worker disabled (BUYER_ENABLED=false) — running read-only monitoring",
    );
  }

  const shutdown = async () => {
    logger.info("Stopping app");
    await client.disconnect();
    await closeQueue();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await collectorLoop;
}

await main();