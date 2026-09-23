import pino from "pino";
import { env } from "../config/env.js";
import { createTelegramClient } from "../marketplaces/telegram-stars/client.js";
import { closeRedis } from "../redis/client.js";
import { closeDb } from "../db/client.js";
import {
  createCollectorSession,
  runCollectorLoop,
} from "./listing-collector.js";
import { describeFatalError, isFatalRpcError, notifyFatalAndExit, startSweepWatchdog, stopSweepWatchdog } from "../watchdog.js";

const logger = pino({ name: "listing-collector" });

async function main(): Promise<void> {
  logger.info("Starting read-only Telegram Stars collector");
  if ((env.TELEGRAM_BOT_TOKEN && !env.TELEGRAM_CHAT_ID) || (!env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID)) {
    logger.warn("Telegram notifications are partially configured; fatal alerts are disabled");
  }

  const client = createTelegramClient();
  try {
    await client.connect();
  } catch (error) {
    if (isFatalRpcError(error)) {
      await notifyFatalAndExit(`MTProto connection fatal: ${describeFatalError(error)}`);
    }
    throw error;
  }

  const watchdogTimer = startSweepWatchdog();

  const shutdown = async () => {
    logger.info("Stopping collector");
    stopSweepWatchdog();
    clearInterval(watchdogTimer);
    await client.disconnect();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  try {
    let commissionRate: number;
    try {
      commissionRate = await createCollectorSession(client);
    } catch (error) {
      if (isFatalRpcError(error)) {
        await notifyFatalAndExit(`MTProto initialization fatal: ${describeFatalError(error)}`);
      }
      throw error;
    }
    await runCollectorLoop(client, commissionRate);
  } finally {
    stopSweepWatchdog();
    clearInterval(watchdogTimer);
    await client.disconnect();
  }
}

await main();
