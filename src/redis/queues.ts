import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { redis } from "./client.js";

export type PurchaseJobData = {
  slug: string;
  expectedPriceStars: number;
};

export const purchaseQueue = new Queue<PurchaseJobData>(env.BUYER_QUEUE_NAME, {
  connection: redis,
});

export async function enqueuePurchase(
  slug: string,
  expectedPriceStars: number,
): Promise<string | null> {
  if (!env.BUYER_ENABLED) {
    return null;
  }

  const job = await purchaseQueue.add(
    "purchase",
    { slug, expectedPriceStars },
    {
      jobId: `purchase:${slug}`,
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );
  return job.id ?? "";
}

export async function closeQueue(): Promise<void> {
  await purchaseQueue.close();
}