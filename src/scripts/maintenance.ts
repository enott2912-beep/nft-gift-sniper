import pino from "pino";
import { sql } from "drizzle-orm";
import { db, closeDb } from "../db/client.js";

const logger = pino({ name: "maintenance" });
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const RUN_INTERVAL_MS = 24 * 60 * 60 * 1000;

async function runRetention(): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_MS);
  const result = await db.execute(sql`
    DELETE FROM listings
    WHERE status = 'inactive'
      AND updated_at < ${cutoff.toISOString()}::timestamptz
  `);

  logger.info(
    { deletedInactiveListings: Number(result.count ?? 0), cutoff: cutoff.toISOString() },
    "Inactive listing retention completed",
  );
}

async function main(): Promise<void> {
  logger.info({ retentionDays: 30 }, "Starting database maintenance service");

  const run = async () => {
    try {
      await runRetention();
    } catch (error) {
      logger.error({ err: error }, "Database maintenance failed");
    }
  };

  await run();
  const timer = setInterval(() => void run(), RUN_INTERVAL_MS);

  const shutdown = async () => {
    clearInterval(timer);
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

await main();
