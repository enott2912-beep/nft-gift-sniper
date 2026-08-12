import { db, closeDb } from "./client.js";
import { listings } from "./schema/index.js";

async function main() {
  const rows = await db.select().from(listings);
  console.log(`Total listings in database: ${rows.length}`);

  if (rows.length > 0) {
    console.table(
      rows.map((row) => ({
        slug: row.slug,
        giftId: row.giftId,
        title: row.title ?? "N/A",
        priceStars: row.resalePriceStars,
        status: row.status,
        updatedAt: row.updatedAt?.toISOString(),
      })),
    );
  } else {
    console.log("No listings found in the database yet.");
  }

  await closeDb();
}

await main();
