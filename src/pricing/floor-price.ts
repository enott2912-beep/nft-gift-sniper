import { and, eq, min, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { listings } from "../db/schema/index.js";

export type FloorPriceFilter = {
  giftId: string;
  modelName?: string | null;
  backdropName?: string | null;
  patternName?: string | null;
};

export type FloorPriceResult = {
  floorPrice: number | null;
  netFloorPrice: number | null;
  activeCount: number;
};

export async function getFloorPrice(
  filter: FloorPriceFilter,
  commissionRate: number,
): Promise<FloorPriceResult> {
  const conditions = [
    eq(listings.giftId, filter.giftId),
    eq(listings.status, "active"),
  ];
  if (filter.modelName) conditions.push(eq(listings.modelName, filter.modelName));
  if (filter.backdropName) conditions.push(eq(listings.backdropName, filter.backdropName));
  if (filter.patternName) conditions.push(eq(listings.patternName, filter.patternName));

  const [result] = await db
    .select({
      minPrice: min(listings.resalePriceStars),
      count: sql<number>`count(*)::int`,
    })
    .from(listings)
    .where(and(...conditions));

  const floorPrice = result?.minPrice ?? null;
  return {
    floorPrice,
    netFloorPrice:
      floorPrice !== null ? Math.floor(floorPrice * (1 - commissionRate)) : null,
    activeCount: result?.count ?? 0,
  };
}
