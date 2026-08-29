import { db, closeDb } from "../db/client.js";
import { listings, type Listing } from "../db/schema/index.js";
import { evaluateListing } from "./strategy-engine.js";
import { getResaleCommissionPermille } from "../marketplaces/telegram-stars/app-config.js";
import { createTelegramClient } from "../marketplaces/telegram-stars/client.js";

async function main() {
  const client = createTelegramClient();
  await client.connect();
  const permille = await getResaleCommissionPermille(client);
  await client.disconnect();

  const commissionRate = 1 - permille / 1000;
  console.log(`\n━━━ Strategy Backtest ━━━`);
  console.log(`Commission: ${permille}‰ seller share (${((1000 - permille) / 10).toFixed(1)}% Telegram fee)\n`);

  const allListings = (await db
    .select({
      slug: listings.slug,
      giftId: listings.giftId,
      title: listings.title,
      modelName: listings.modelName,
      backdropName: listings.backdropName,
      patternName: listings.patternName,
      modelRarityPermille: listings.modelRarityPermille,
      backdropRarityPermille: listings.backdropRarityPermille,
      patternRarityPermille: listings.patternRarityPermille,
      resalePriceStars: listings.resalePriceStars,
    })
    .from(listings)) as unknown as Listing[];
  console.log(`Total listings: ${allListings.length}\n`);

  const results = { buy: 0, skip: 0, noRule: 0 };

  for (const listing of allListings) {
    const decision = await evaluateListing(listing, commissionRate, undefined, {
      persist: false,
    });

    if (!decision) {
      results.noRule++;
      continue;
    }

    const a = decision.analysis;

    if (decision.action === "BUY") {
      results.buy++;
      console.log(`✅ WOULD BUY: ${listing.slug}`);
      console.log(`   Gift: ${listing.giftId} | ${listing.title ?? "—"}`);
      console.log(`   Attrs: model=${listing.modelName ?? "—"} backdrop=${listing.backdropName ?? "—"} pattern=${listing.patternName ?? "—"}`);
      console.log(`   ┌─ listingPrice:         ${a.listingPrice} ⭐`);
      console.log(`   ├─ floorPrice:           ${a.floorPrice} ⭐`);
      console.log(`   ├─ netFloorPrice:        ${a.netFloorPrice} ⭐  (after ${(1000 - permille) / 10}% Telegram fee)`);
      console.log(`   ├─ fairValue:            ${a.fairValueStars} ⭐`);
      console.log(`   ├─ discountFromFloor:    ${a.discountFromFloorPercent.toFixed(2)}%`);
      console.log(`   ├─ expectedProfit:       ${a.expectedProfit.toFixed(0)} ⭐`);
      console.log(`   └─ expectedMargin (ROI): ${a.expectedMarginPercent.toFixed(2)}%`);
      console.log();
    } else {
      results.skip++;
      if (results.skip <= 5) {
        console.log(`❌ SKIP: ${listing.slug}`);
        console.log(`   ┌─ listingPrice:         ${a.listingPrice} ⭐`);
        console.log(`   ├─ floorPrice:           ${a.floorPrice} ⭐`);
        console.log(`   ├─ netFloorPrice:        ${a.netFloorPrice} ⭐`);
        console.log(`   ├─ fairValue:            ${a.fairValueStars} ⭐`);
        console.log(`   ├─ discountFromFloor:    ${a.discountFromFloorPercent.toFixed(2)}%`);
        console.log(`   ├─ expectedProfit:       ${a.expectedProfit.toFixed(0)} ⭐`);
        console.log(`   ├─ expectedMargin (ROI): ${a.expectedMarginPercent.toFixed(2)}%`);
        console.log(`   └─ reasons: ${decision.skipReasons.join("; ")}`);
        console.log();
      }
    }
  }

  console.log(`\n━━━ Summary ━━━`);
  console.log(`WOULD BUY: ${results.buy}`);
  console.log(`SKIP:      ${results.skip}`);
  console.log(`No Rule:   ${results.noRule}`);

  await closeDb();
}

await main();
