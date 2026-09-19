import "dotenv/config";
import { createTelegramClient, fetchResaleStarGifts } from "../marketplaces/telegram-stars/client.js";

const known11Gifts = [
  { id: "5882260270843168924", name: "UFC Strike" },
  { id: "5839094187366024301", name: "Khabib’s Papakha" },
  { id: "5886387158889005864", name: "Timeless Book" },
  { id: "5886756255493523118", name: "Mood Pack" },
  { id: "5832644211639321671", name: "Pool Float" },
  { id: "5832497899283415733", name: "Surge Board" },
  { id: "5882129648002794519", name: "Fine Pen" },
  { id: "5834651202612102354", name: "Durov’s Glasses" },
  { id: "6014591077976114307", name: "Snoop Dogg" },
  { id: "6012607142387778152", name: "Swag Bag" },
  { id: "6012435906336654262", name: "Snoop Cigar" },
];

async function main() {
  const client = createTelegramClient();
  await client.connect();

  console.log("Testing 11 known gift IDs from database...");
  for (const item of known11Gifts) {
    try {
      const page = await fetchResaleStarGifts(client, item.id, "", 1);
      console.log(`- ${item.name} (${item.id}): ${page.gifts.length} resale listings returned`);
    } catch (err: any) {
      console.log(`- ${item.name} (${item.id}): ERROR - ${err.message || err}`);
    }
    await new Promise((r) => setTimeout(r, 600));
  }

  await client.disconnect();
}

main().catch(console.error);
