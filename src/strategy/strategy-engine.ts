import pino from "pino";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { listings, purchases, type Listing } from "../db/schema/index.js";
import { getFloorPrice } from "../pricing/floor-price.js";
import { computeFairValue } from "../pricing/fair-value.js";
import { findMatchingRules } from "./filters.js";
import {
  evaluatePriceStrategy,
  type StrategyDecision,
} from "./price-strategy.js";

const logger = pino({ name: "strategy-engine" });

export async function evaluateListing(
  listing: Listing,
  commissionRate: number,
): Promise<StrategyDecision | null> {
  const matchingRules = await findMatchingRules(listing);
  if (matchingRules.length === 0) return null;

  const floorResult = await getFloorPrice(
    { giftId: listing.giftId },
    commissionRate,
  );
  if (floorResult.floorPrice === null || floorResult.netFloorPrice === null) {
    logger.warn({ slug: listing.slug }, "No floor price available");
    return null;
  }

  const fairValue = await computeFairValue(listing, commissionRate);
  const fairValueStars = fairValue?.fairValueStars ?? floorResult.floorPrice;

  let bestDecision: StrategyDecision | null = null;
  for (const rule of matchingRules) {
    const decision = evaluatePriceStrategy(
      listing.resalePriceStars,
      floorResult.floorPrice,
      floorResult.netFloorPrice,
      fairValueStars,
      rule,
    );
    if (decision.action === "BUY") {
      bestDecision = decision;
      break;
    }
    if (
      !bestDecision ||
      decision.skipReasons.length < bestDecision.skipReasons.length
    ) {
      bestDecision = decision;
    }
  }

  if (bestDecision?.action === "BUY") {
    await recordWouldBuy(listing, bestDecision);
  }

  return bestDecision;
}

async function recordWouldBuy(
  listing: Listing,
  decision: StrategyDecision,
): Promise<void> {
  const now = new Date();

  await db
    .update(listings)
    .set({ wouldBuyAt: now })
    .where(eq(listings.slug, listing.slug));

  await db.insert(purchases).values({
    slug: listing.slug,
    giftId: listing.giftId,
    priceStars: listing.resalePriceStars,
    status: "would_buy",
    rawPayload: {
      analysis: decision.analysis,
      ruleId: decision.matchedRule?.id,
    },
  });

  logger.info(
    {
      slug: listing.slug,
      price: decision.analysis.listingPrice,
      floor: decision.analysis.floorPrice,
      netFloor: decision.analysis.netFloorPrice,
      fairValue: decision.analysis.fairValueStars,
      discountPct: +decision.analysis.discountFromFloorPercent.toFixed(1),
      profitStars: +decision.analysis.expectedProfit.toFixed(0),
      marginPct: +decision.analysis.expectedMarginPercent.toFixed(1),
    },
    "WOULD BUY",
  );
}
