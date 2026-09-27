import { Worker } from "bullmq";
import type { TelegramClient } from "telegram";
import pino from "pino";
import { env } from "../config/env.js";
import { redis } from "../redis/client.js";
import type { PurchaseJobData } from "../redis/queues.js";
import { purchaseResaleGift } from "./stars-buyer.js";
import { withPurchaseLock, RiskRejectionError } from "../risk/risk-manager.js";
import { sendNotification, giftUrl } from "../notifications/telegram.js";
import { describeFatalError, isFatalRpcError, notifyFatalAndExit } from "../watchdog.js";
import {
  buyerDuration,
  purchasesTotal,
} from "../metrics/index.js";

const logger = pino({ name: "purchase-worker" });

export async function createPurchaseWorker(
  client: TelegramClient,
): Promise<Worker<PurchaseJobData>> {
  if (!env.BUYER_ENABLED) {
    throw new Error("Buyer disabled (BUYER_ENABLED=false)");
  }

  const worker = new Worker<PurchaseJobData>(
    env.BUYER_QUEUE_NAME,
    async (job) => {
      const { slug, expectedPriceStars } = job.data;
      const jobStart = Date.now();

      try {
        await withPurchaseLock(async () => {
          await purchaseResaleGift(client, slug, expectedPriceStars);
        });
        buyerDuration.observe({ phase: "total" }, (Date.now() - jobStart) / 1000);
      } catch (error) {
        if (isFatalRpcError(error)) {
          logger.error({ slug, err: describeFatalError(error) }, "Fatal RPC error in purchase job");
          await notifyFatalAndExit(`Fatal RPC error in buyer: ${describeFatalError(error)}`);
        }
        throw error;
      }

      await sendNotification(
        `Purchase completed: ${slug} for ${expectedPriceStars} stars\n🔗 View gift: ${giftUrl(slug)}`,
      );
    },
    {
      connection: redis,
      concurrency: 1,
    },
  );

  worker.on("completed", (job) => {
    purchasesTotal.inc({ status: "completed" });
    logger.info(
      { slug: job.data.slug, price: job.data.expectedPriceStars },
      "Purchase job completed",
    );
  });

  worker.on("failed", (job, error) => {
    purchasesTotal.inc({ status: "failed" });
    if (isFatalRpcError(error)) {
      void notifyFatalAndExit(`Fatal RPC error in buyer job: ${describeFatalError(error)}`);
      return;
    }
    const reason =
      error instanceof RiskRejectionError
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
    logger.warn({ slug: job?.data.slug, reason }, "Purchase job failed");
    void sendNotification(
      `Purchase skipped: ${job?.data.slug} — ${reason}\n🔗 View gift: ${giftUrl(job?.data.slug ?? "")}`,
    );
  });

  worker.on("error", (error) => {
    if (isFatalRpcError(error)) {
      void notifyFatalAndExit(`Fatal RPC error in purchase worker: ${describeFatalError(error)}`);
      return;
    }
    logger.error({ err: error }, "Purchase worker error");
  });

  return worker;
}