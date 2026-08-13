import { getFloorPrice } from "./floor-price.js";
import type { Listing } from "../db/schema/index.js";

export type AttributeRarity = {
  attributeType: "model" | "backdrop" | "pattern";
  name: string;
  rarityPermille: number;
  frequencyPercent: number;
};

export type FairValueResult = {
  fairValueStars: number;
  baseFloorPrice: number;
  rarityPremiumPercent: number;
  attributeRarities: AttributeRarity[];
};

export async function computeFairValue(
  listing: Pick<
    Listing,
    | "giftId"
    | "modelName"
    | "backdropName"
    | "patternName"
    | "modelRarityPermille"
    | "backdropRarityPermille"
    | "patternRarityPermille"
  >,
  commissionRate: number,
): Promise<FairValueResult | null> {
  const floorResult = await getFloorPrice(
    { giftId: listing.giftId },
    commissionRate,
  );
  if (floorResult.floorPrice === null) return null;

  const attributeRarities: AttributeRarity[] = [];
  let combinedPremiumMultiplier = 1;

  const dimensions: Array<{
    type: "model" | "backdrop" | "pattern";
    name: string | null;
    permille: number | null;
  }> = [
    { type: "model", name: listing.modelName, permille: listing.modelRarityPermille },
    { type: "backdrop", name: listing.backdropName, permille: listing.backdropRarityPermille },
    { type: "pattern", name: listing.patternName, permille: listing.patternRarityPermille },
  ];

  for (const dim of dimensions) {
    if (!dim.name || dim.permille === null) continue;

    const frequencyPercent = dim.permille / 10;

    attributeRarities.push({
      attributeType: dim.type,
      name: dim.name,
      rarityPermille: dim.permille,
      frequencyPercent,
    });

    // Premium: inversely proportional to frequency (data-driven from Telegram's rarityPermille)
    //   500‰ (50%) → 1.00×  (common, no premium)
    //   100‰ (10%) → 1.21×  (+21%)
    //    50‰  (5%) → 1.30×  (+30%)
    //    10‰  (1%) → 1.51×  (+51%)
    //     1‰ (0.1%)→ 1.81×  (+81%)
    const freqRatio = dim.permille / 500;
    const premium =
      freqRatio > 0 ? Math.max(0, -Math.log10(freqRatio)) * 0.3 : 0;
    combinedPremiumMultiplier *= 1 + premium;
  }

  const rarityPremiumPercent = (combinedPremiumMultiplier - 1) * 100;
  const fairValueStars = Math.round(
    floorResult.floorPrice * combinedPremiumMultiplier,
  );

  return {
    fairValueStars,
    baseFloorPrice: floorResult.floorPrice,
    rarityPremiumPercent,
    attributeRarities,
  };
}
