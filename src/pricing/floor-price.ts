import { and, eq, gt, min, ne, sql } from "drizzle-orm";
import pino from "pino";
import { db } from "../db/client.js";
import { env } from "../config/env.js";
import { listings } from "../db/schema/index.js";

const logger = pino({ name: "floor-price" });

export type FloorPriceFilter = {
  giftId: string;
  modelName?: string | null;
  backdropName?: string | null;
  patternName?: string | null;
  excludeSlug?: string;
};

export type FloorPriceResult = {
  floorPrice: number | null;
  netFloorPrice: number | null;
  activeCount: number;
  floorListingSlug: string | null;
  floorListingLastSeenAt: Date | null;
};

export async function getFloorPrice(
  filter: FloorPriceFilter,
  commissionRate: number,
): Promise<FloorPriceResult> {
  const conditions = [
    eq(listings.giftId, filter.giftId),
    eq(listings.status, "active"),
    gt(listings.lastSeenAt, new Date(Date.now() - env.MAX_FLOOR_AGE_MS)),
  ];
  if (filter.modelName) conditions.push(eq(listings.modelName, filter.modelName));
  if (filter.backdropName) conditions.push(eq(listings.backdropName, filter.backdropName));
  if (filter.patternName) conditions.push(eq(listings.patternName, filter.patternName));
  if (filter.excludeSlug) conditions.push(ne(listings.slug, filter.excludeSlug));

  const [result] = await db
    .select({
      minPrice: min(listings.resalePriceStars),
      count: sql<number>`count(*)::int`,
    })
    .from(listings)
    .where(and(...conditions));

  const activeCount = result?.count ?? 0;
  if (activeCount < env.MIN_FLOOR_SAMPLE_SIZE) {
    logger.debug(
      {
        giftId: filter.giftId,
        activeCount,
        minRequired: env.MIN_FLOOR_SAMPLE_SIZE,
      },
      "Floor rejected: insufficient sample size",
    );
    return {
      floorPrice: null,
      netFloorPrice: null,
      activeCount,
      floorListingSlug: null,
      floorListingLastSeenAt: null,
    };
  }

  const floorPrice = result?.minPrice ?? null;

  let floorListingSlug: string | null = null;
  let floorListingLastSeenAt: Date | null = null;
  if (floorPrice !== null) {
    const [floorListing] = await db
      .select({ slug: listings.slug, lastSeenAt: listings.lastSeenAt })
      .from(listings)
      .where(
        and(
          ...conditions,
          eq(listings.resalePriceStars, floorPrice),
        ),
      )
      .orderBy(listings.slug)
      .limit(1);
    floorListingSlug = floorListing?.slug ?? null;
    floorListingLastSeenAt = floorListing?.lastSeenAt ?? null;
  }

  return {
    floorPrice,
    netFloorPrice:
      floorPrice !== null ? Math.floor(floorPrice * (1 - commissionRate)) : null,
    activeCount,
    floorListingSlug,
    floorListingLastSeenAt,
  };
}
