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
import { describeFatalError, isFatalRpcError, notifyFatalAndExit, startSweepWatchdog, stopSweepWatchdog } from "./watchdog.js";

const logger = pino({ name: "app" });

async function main(): Promise<void> {
  const client = createTelegramClient();
  await client.connect();
  logger.info("MTProto client connected");

  const commissionRate = await createCollectorSession(client);

  const watchdogTimer = startSweepWatchdog();

  const collectorLoop = runCollectorLoop(client, commissionRate).catch(
    async (error) => {
      if (isFatalRpcError(error)) {
        await notifyFatalAndExit(`Collector loop fatal: ${describeFatalError(error)}`);
      }
      logger.error({ err: error }, "Collector loop terminated");
      await notifyFatalAndExit("Collector loop terminated unexpectedly");
    },
  );

  let worker: Awaited<ReturnType<typeof createPurchaseWorker>> | null = null;
  if (env.BUYER_ENABLED) {
    worker = await createPurchaseWorker(client);
    logger.info("Purchase worker started");

    worker.on("closed", () => {
      logger.warn("Purchase worker closed");
    });
    worker.on("error", (error) => {
      if (isFatalRpcError(error)) {
        void notifyFatalAndExit(`Purchase worker fatal: ${describeFatalError(error)}`);
      }
    });
  } else {
    logger.info(
      "Purchase worker disabled (BUYER_ENABLED=false) — running read-only monitoring",
    );
  }

  const shutdown = async () => {
    logger.info("Stopping app");
    stopSweepWatchdog();
    if (watchdogTimer) clearInterval(watchdogTimer);
    try {
      if (worker) await worker.close();
    } catch {}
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