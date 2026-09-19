import "dotenv/config";
import { createTelegramClient, fetchCatalogStarGifts, fetchResaleStarGifts } from "../marketplaces/telegram-stars/client.js";

function asRecord(val: unknown): Record<string, unknown> | undefined {
  return typeof val === "object" && val !== null ? (val as Record<string, unknown>) : undefined;
}

function getNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint" || typeof value === "string") {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

async function main() {
  const client = createTelegramClient();
  await client.connect();

  const catalog = await fetchCatalogStarGifts(client);
  const limitedGifts: Array<{ id: string; title: string; stars: string }> = [];

  for (const item of catalog) {
    const raw = asRecord(item);
    if (!raw) continue;
    const isLimited = raw.limited === true || getNumber(raw.availabilityTotal) !== null;
    if (isLimited) {
      limitedGifts.push({
        id: String(raw.id),
        title: String(raw.title ?? "Unknown"),
        stars: String(raw.stars ?? "0"),
      });
    }
  }

  console.log(`Checking resale status for all ${limitedGifts.length} limited gifts...`);

  const activeResaleGifts: Array<{ id: string; title: string; sampleSlug?: string; samplePrice?: string }> = [];
  const emptyResaleGifts: Array<{ id: string }> = [];

  let count = 0;
  for (const gift of limitedGifts) {
    count++;
    try {
      const page = await fetchResaleStarGifts(client, gift.id, "", 1);
      if (page.gifts.length > 0) {
        const first = asRecord(page.gifts[0]);
        const title = String(first?.title ?? gift.title);
        const sampleSlug = String(first?.slug ?? "");
        const samplePrice = String(first?.resellStars ?? "");
        activeResaleGifts.push({ id: gift.id, title, sampleSlug, samplePrice });
        console.log(`[${count}/${limitedGifts.length}] ACTIVE: ${title} (${gift.id}) - sample ${sampleSlug} @ ${samplePrice} stars`);
      } else {
        emptyResaleGifts.push({ id: gift.id });
      }
    } catch (err: any) {
      console.log(`[${count}/${limitedGifts.length}] ERROR on ${gift.id}:`, err.message || err);
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  console.log(`\n========================================`);
  console.log(`RESULTS SUMMARY:`);
  console.log(`Total limited gifts scanned: ${limitedGifts.length}`);
  console.log(`Active resale gifts: ${activeResaleGifts.length}`);
  console.log(`Empty gifts (0 listings): ${emptyResaleGifts.length}`);
  console.log(`\nAll Active Resale Gifts:`);
  console.table(activeResaleGifts);

  await client.disconnect();
}

main().catch(console.error);
