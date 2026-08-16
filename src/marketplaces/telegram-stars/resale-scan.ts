import type { TelegramClient } from "telegram";
import { fetchResaleStarGifts } from "./client.js";

export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value && typeof value === "object" && "toString" in value) {
    const parsed = Number(String(value));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

type ResaleGift = Record<string, unknown>;

export type { ResaleGift };

export function findResaleGiftBySlug(
  gifts: unknown[],
  slug: string,
): ResaleGift | undefined {
  return gifts
    .map(asRecord)
    .find((gift) => gift?.slug === slug);
}

export function getResalePriceStars(gift: ResaleGift): number | null {
  const direct = toNumber(gift.resellStars ?? gift.resaleStars ?? gift.stars);
  if (direct !== null) return direct;

  const resellAmount = Array.isArray(gift.resellAmount) ? gift.resellAmount : [];
  for (const amount of resellAmount) {
    const parsed = toNumber(asRecord(amount)?.amount);
    if (parsed !== null) return parsed;
  }
  return null;
}

export type FloorRecheckResult =
  | { ok: true }
  | { ok: false; reason: string };

export async function recheckFloorListing(
  client: TelegramClient,
  giftId: string,
  floorSlug: string,
  expectedPrice: number,
): Promise<FloorRecheckResult> {
  let offset = "";
  let found: ResaleGift | undefined;

  do {
    const page = await fetchResaleStarGifts(client, giftId, offset, 50);
    found = findResaleGiftBySlug(page.gifts, floorSlug);
    if (found) break;
    offset = page.nextOffset;
  } while (offset.length > 0);

  if (!found) {
    return {
      ok: false,
      reason: `Floor lot ${floorSlug} no longer present on the resale market`,
    };
  }

  const livePrice = getResalePriceStars(found);
  if (livePrice !== expectedPrice) {
    return {
      ok: false,
      reason: `Floor lot ${floorSlug} price changed: expected ${expectedPrice}, now ${livePrice}`,
    };
  }

  return { ok: true };
}