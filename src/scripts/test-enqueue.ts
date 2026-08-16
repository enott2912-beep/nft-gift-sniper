import { env } from "../config/env.js";
import { enqueuePurchase, closeQueue } from "../redis/queues.js";
import { closeRedis } from "../redis/client.js";

async function main(): Promise<void> {
  console.log(`BUYER_ENABLED=${env.BUYER_ENABLED}`);

  const result = await enqueuePurchase("test-slug-enqueue-gate", 10);
  console.log("enqueuePurchase returned");

  if (env.BUYER_ENABLED) {
    console.log(
      result === null
        ? "enqueuePurchase returned null (no-op)"
        : `enqueuePurchase returned job id: ${result}`,
    );
  } else {
    console.log(
      result === null
        ? "PASS: enqueuePurchase refused to enqueue (BUYER_ENABLED=false) — purchase worker never starts"
        : "FAIL: enqueuePurchase enqueued despite BUYER_ENABLED=false",
    );
  }

  await closeQueue();
  console.log("queue closed");
  await closeRedis();
  console.log("redis closed");
  process.exit(0);
}

await main();