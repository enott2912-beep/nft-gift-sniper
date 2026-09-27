import pino from "pino";
import { eq } from "drizzle-orm";
import type { TelegramClient } from "telegram";
import { db } from "../db/client.js";
import { listings, purchases, type Listing } from "../db/schema/index.js";
import { getFloorPrice } from "../pricing/floor-price.js";
import { computeFairValue } from "../pricing/fair-value.js";
import { recheckFloorListing } from "../marketplaces/telegram-stars/resale-scan.js";
import { findMatchingRules } from "./filters.js";
import {
  evaluatePriceStrategy,
  type StrategyDecision,
} from "./price-strategy.js";
import {
  evaluationsTotal,
  decisionsTotal,
  staleFloorRejections,
  candidateDiscountPercent,
} from "../metrics/index.js";

const logger = pino({ name: "strategy-engine" });

export async function evaluateListing(
  listing: Listing,
  commissionRate: number,
  client?: TelegramClient,
  options?: { persist?: boolean },
): Promise<StrategyDecision | null> {
  evaluationsTotal.inc();
  const matchingRules = await findMatchingRules(listing);
  if (matchingRules.length === 0) {
    decisionsTotal.inc({ action: "skip", reason: "no_matching_rules" });
    return null;
  }

  const floorResult = await getFloorPrice(
    { giftId: listing.giftId, excludeSlug: listing.slug },
    commissionRate,
  );
  if (floorResult.floorPrice === null || floorResult.netFloorPrice === null) {
    decisionsTotal.inc({ action: "skip", reason: "no_floor_price" });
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

  if (bestDecision?.action !== "BUY") {
    const primaryReason = bestDecision?.skipReasons[0] ?? "rejected";
    decisionsTotal.inc({ action: "skip", reason: primaryReason });
    return bestDecision;
  }

  // Only perform live floor re-check for actual BUY candidates to guard against stale floor
  let floorCheckedAt: string | null = null;
  if (client && floorResult.floorListingSlug) {
    let recheck;
    try {
      recheck = await recheckFloorListing(
        client,
        listing.giftId,
        floorResult.floorListingSlug,
        floorResult.floorPrice,
      );
    } catch (error) {
      staleFloorRejections.inc({ reason: "recheck_error" });
      logger.warn({ slug: listing.slug, err: error }, "Floor re-check failed with an error, skipping decision");
      return null;
    }
    floorCheckedAt = new Date().toISOString();
    if (!recheck.ok) {
      const staleReason = recheck.reason ?? "lot_gone";
      staleFloorRejections.inc({ reason: staleReason });
      logger.warn(
        { slug: listing.slug, floorSlug: floorResult.floorListingSlug, reason: recheck.reason },
        "Floor re-check failed, treating floor as stale and skipping decision",
      );
      return null;
    }
  }

  candidateDiscountPercent.observe(bestDecision.analysis.discountFromFloorPercent);
  decisionsTotal.inc({ action: "buy", reason: "profitable" });

  if (options?.persist !== false) {
    await recordWouldBuy(listing, bestDecision, {
      floorCheckedAt,
      floorListingSlug: floorResult.floorListingSlug,
      floorListingLastSeenAt: floorResult.floorListingLastSeenAt,
      floorActiveCount: floorResult.activeCount,
    });
  }

  return bestDecision;
}

type FloorAuditInfo = {
  floorCheckedAt: string | null;
  floorListingSlug: string | null;
  floorListingLastSeenAt: Date | null;
  floorActiveCount: number;
};

async function recordWouldBuy(
  listing: Listing,
  decision: StrategyDecision,
  floor: FloorAuditInfo,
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
      floorCheckedAt: floor.floorCheckedAt,
      floorListingSlug: floor.floorListingSlug,
      floorListingLastSeenAt: floor.floorListingLastSeenAt?.toISOString() ?? null,
      floorActiveCount: floor.floorActiveCount,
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
      floorCheckedAt: floor.floorCheckedAt,
      floorListingSlug: floor.floorListingSlug,
    },
    "WOULD BUY",
  );
}
