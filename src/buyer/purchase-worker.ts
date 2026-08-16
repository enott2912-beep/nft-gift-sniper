import { Worker } from "bullmq";
import type { TelegramClient } from "telegram";
import pino from "pino";
import { env } from "../config/env.js";
import { redis } from "../redis/client.js";
import type { PurchaseJobData } from "../redis/queues.js";
import { createTelegramClient } from "../marketplaces/telegram-stars/client.js";
import { purchaseResaleGift } from "./stars-buyer.js";
import { withPurchaseLock, RiskRejectionError } from "../risk/risk-manager.js";
import { sendNotification } from "../notifications/telegram.js";

const logger = pino({ name: "purchase-worker" });

export async function createPurchaseWorker(): Promise<Worker<PurchaseJobData>> {
  if (!env.BUYER_ENABLED) {
    throw new Error("Buyer disabled (BUYER_ENABLED=false)");
  }

  const client: TelegramClient = createTelegramClient();
  await client.connect();

  const worker = new Worker<PurchaseJobData>(
    env.BUYER_QUEUE_NAME,
    async (job) => {
      const { slug, expectedPriceStars } = job.data;

      await withPurchaseLock(async () => {
        await purchaseResaleGift(client, slug, expectedPriceStars);
      });

      await sendNotification(
        `Purchase completed: ${slug} for ${expectedPriceStars} stars`,
      );
    },
    {
      connection: redis,
      concurrency: 1,
    },
  );

  worker.on("completed", (job) => {
    logger.info(
      { slug: job.data.slug, price: job.data.expectedPriceStars },
      "Purchase job completed",
    );
  });

  worker.on("failed", (job, error) => {
    const reason =
      error instanceof RiskRejectionError
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
    logger.warn({ slug: job?.data.slug, reason }, "Purchase job failed");
    void sendNotification(
      `Purchase skipped: ${job?.data.slug} — ${reason}`,
    );
  });

  worker.on("error", (error) => {
    logger.error({ err: error }, "Purchase worker error");
  });

  worker.on("closed", () => {
    void client.disconnect();
  });

  return worker;
}