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
import {
  startMetricsServer,
  stopMetricsServer,
  mtprotoConnectionStatus,
} from "./metrics/index.js";
import { startMetricsPoller, stopMetricsPoller } from "./metrics/poller.js";

const logger = pino({ name: "app" });

async function main(): Promise<void> {
  if (env.METRICS_ENABLED) {
    try {
      await startMetricsServer(env.METRICS_PORT);
      startMetricsPoller();
    } catch (error) {
      logger.error({ err: error }, "Failed to start Prometheus metrics server");
    }
  }

  if ((env.TELEGRAM_BOT_TOKEN && !env.TELEGRAM_CHAT_ID) || (!env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID)) {
    logger.warn("Telegram notifications are partially configured; fatal alerts are disabled");
  }

  const client = createTelegramClient();
  try {
    await client.connect();
    mtprotoConnectionStatus.set(1);
  } catch (error) {
    mtprotoConnectionStatus.set(0);
    if (isFatalRpcError(error)) {
      await notifyFatalAndExit(`MTProto connection fatal: ${describeFatalError(error)}`);
    }
    throw error;
  }
  logger.info("MTProto client connected");

  let commissionRate: number;
  try {
    commissionRate = await createCollectorSession(client);
  } catch (error) {
    if (isFatalRpcError(error)) {
      await notifyFatalAndExit(`MTProto initialization fatal: ${describeFatalError(error)}`);
    }
    throw error;
  }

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
    stopMetricsPoller();
    await stopMetricsServer();
    stopSweepWatchdog();
    if (watchdogTimer) clearInterval(watchdogTimer);
    try {
      if (worker) await worker.close();
    } catch {}
    mtprotoConnectionStatus.set(0);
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
