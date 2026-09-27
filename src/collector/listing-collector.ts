import { and, eq, notInArray } from "drizzle-orm";
import pino from "pino";
import { env } from "../config/env.js";
import { db } from "../db/client.js";
import { listings, type NewListing } from "../db/schema/index.js";
import type { TelegramClient } from "telegram";
import { fetchResaleStarGifts, fetchCatalogStarGifts } from "../marketplaces/telegram-stars/client.js";
import { getResaleCommissionPermille } from "../marketplaces/telegram-stars/app-config.js";
import { evaluateListing } from "../strategy/index.js";
import { claimListing } from "../redis/dedup.js";
import { enqueuePurchase } from "../redis/queues.js";
import { redis } from "../redis/client.js";
import { sendNotification, giftUrl } from "../notifications/telegram.js";
import {
  describeFatalError,
  isFatalRpcError,
  markSweepCompleted,
  notifyFatalAndExit,
} from "../watchdog.js";
import {
  catalogGiftsMonitored,
  sweepsTotal,
  sweepDuration,
  fullSweepDuration,
  listingsScannedTotal,
  listingsClaimedTotal,
  activeListingsGauge,
} from "../metrics/index.js";

const logger = pino({ name: "listing-collector" });
const SWEEP_CURSOR_KEY = "collector:last-completed-gift-id";
const defaultMonitoredGiftIds = [
  "6014591077976114307",
  "6012607142387778152",
  "6012435906336654262",
  "6014675319464657779",
  "6014697240977737490",
  "5999277561060787166",
  "5999298447486747746",
  "5999116401002939514",
  "5902339509239940491",
  "5898012527257715797",
];

async function getLimitedGiftIds(client: TelegramClient): Promise<string[]> {
  try {
    const catalog = await fetchCatalogStarGifts(client);
    const limitedIds: string[] = [];

    for (const item of catalog) {
      const raw = asRecord(item);
      if (!raw) continue;
      const giftId = getText(raw.id);
      if (giftId && (raw.limited === true || getNumber(raw.availabilityTotal) !== null)) {
        limitedIds.push(giftId);
      }
    }

    if (limitedIds.length > 0) {
      logger.info({ count: limitedIds.length }, "Discovered limited gifts from Telegram catalog");
      return limitedIds;
    }
  } catch (error) {
    if (isFatalRpcError(error)) {
      throw error;
    }
    logger.warn({ err: error }, "Failed to fetch live catalog from Telegram, using default gift IDs fallback");
  }

  return defaultMonitoredGiftIds;
}

async function collectOnce(client: TelegramClient, commissionRate: number): Promise<void> {
  const startedAt = Date.now();
  const giftIds = rotateGiftIds(await getLimitedGiftIds(client), await redis.get(SWEEP_CURSOR_KEY));
  catalogGiftsMonitored.set(giftIds.length);
  logger.info({ totalGiftTypes: giftIds.length }, "Starting marketplace sweep across all active limited gift types");

  for (const giftId of giftIds) {
    const giftStartedAt = Date.now();
    await collectGiftListings(client, giftId, commissionRate);
    sweepDuration.observe({ gift_id: giftId }, (Date.now() - giftStartedAt) / 1000);
    markSweepCompleted();
    await redis.set(SWEEP_CURSOR_KEY, giftId);
    logger.info({ giftId, durationMs: Date.now() - giftStartedAt }, "Gift sweep duration");
    const jitter = Math.floor(Math.random() * 400);
    await new Promise((resolve) => setTimeout(resolve, 800 + jitter));
  }

  const durationSec = (Date.now() - startedAt) / 1000;
  fullSweepDuration.observe(durationSec);
  sweepsTotal.inc({ status: "completed" });

  logger.info(
    {
      durationMs: Date.now() - startedAt,
      totalGiftTypes: giftIds.length,
      lastFullSweepAt: new Date().toISOString(),
    },
    "Marketplace sweep completed",
  );
}
const pageLimit = 100;

export function rotateGiftIds(giftIds: string[], lastCompletedGiftId: string | null): string[] {
  if (!lastCompletedGiftId) return giftIds;
  const index = giftIds.indexOf(lastCompletedGiftId);
  if (index === -1) {
    logger.warn({ lastCompletedGiftId }, "Sweep cursor is not present in the live catalog; restarting from first gift");
    return giftIds;
  }
  return [...giftIds.slice(index + 1), ...giftIds.slice(0, index + 1)];
}

type RawGift = Record<string, unknown>;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

function getText(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }

  if (typeof value === "number" || typeof value === "bigint") {
    return value.toString();
  }

  if (typeof value === "object" && value !== null && "value" in value) {
    return (value as any).value.toString();
  }

  return null;
}

function getNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "bigint") {
    const numberValue = Number(value);
    return Number.isSafeInteger(numberValue) ? numberValue : null;
  }

  if (typeof value === "string") {
    const numberValue = Number(value);
    return Number.isSafeInteger(numberValue) ? numberValue : null;
  }

  return null;
}

function getUnixDate(value: unknown): Date | null {
  const numberValue = getNumber(value);
  return numberValue === null ? null : new Date(numberValue * 1000);
}

function readAttribute(raw: RawGift, key: string): { id: string | null; name: string | null; rarityPermille: number | null } {
  const attributes = Array.isArray(raw.attributes) ? raw.attributes : [];
  const attribute = attributes.map(asRecord).find((item) => item?.className === key);
  const value = attribute ?? asRecord(raw[key]);

  if (!value) {
    return { id: null, name: null, rarityPermille: null };
  }

  const document = asRecord(value.document);

  return {
    id: getText(value.id) ?? getText(value.documentId) ?? getText(value.backdropId) ?? getText(document?.id),
    name: getText(value.name),
    rarityPermille: getNumber(value.rarityPermille),
  };
}

function getStarsPrice(raw: RawGift): number | null {
  const directPrice = getNumber(raw.resellStars ?? raw.resaleStars ?? raw.stars);
  if (directPrice !== null) {
    return directPrice;
  }

  const resellAmount = Array.isArray(raw.resellAmount) ? raw.resellAmount : [];

  for (const amount of resellAmount) {
    const amountRecord = asRecord(amount);
    const price = getNumber(amountRecord?.amount);

    if (price !== null) {
      return price;
    }
  }

  return null;
}

function toJsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, nestedValue: unknown) => {
      if (typeof nestedValue === "bigint") {
        return nestedValue.toString();
      }

      return nestedValue;
    }),
  );
}

export function normalizeListing(giftId: string, gift: unknown, seenAt: Date): NewListing | null {
  const raw = asRecord(gift);
  if (!raw) {
    return null;
  }

  const slug = getText(raw.slug);
  const resalePriceStars = getStarsPrice(raw);

  if (!slug || resalePriceStars === null) {
    logger.warn({ giftId }, "Skipping resale gift without slug or Stars price");
    return null;
  }

  const model = readAttribute(raw, "StarGiftAttributeModel");
  const backdrop = readAttribute(raw, "StarGiftAttributeBackdrop");
  const pattern = readAttribute(raw, "StarGiftAttributePattern");

  return {
    slug,
    giftId,
    title: getText(raw.title),
    modelId: model.id,
    modelName: model.name,
    modelRarityPermille: model.rarityPermille,
    backdropId: backdrop.id,
    backdropName: backdrop.name,
    backdropRarityPermille: backdrop.rarityPermille,
    patternId: pattern.id,
    patternName: pattern.name,
    patternRarityPermille: pattern.rarityPermille,
    resalePriceStars,
    listedAt: getUnixDate(raw.date) ?? seenAt,
    updatedAt: seenAt,
    lastSeenAt: seenAt,
    status: "active",
    rawPayload: toJsonSafe(raw),
  };
}

async function upsertListing(listing: NewListing): Promise<void> {
  await db
    .insert(listings)
    .values(listing)
    .onConflictDoUpdate({
      target: listings.slug,
      set: {
        title: listing.title,
        modelId: listing.modelId,
        modelName: listing.modelName,
        modelRarityPermille: listing.modelRarityPermille,
        backdropId: listing.backdropId,
        backdropName: listing.backdropName,
        backdropRarityPermille: listing.backdropRarityPermille,
        patternId: listing.patternId,
        patternName: listing.patternName,
        patternRarityPermille: listing.patternRarityPermille,
        resalePriceStars: listing.resalePriceStars,
        updatedAt: listing.updatedAt,
        lastSeenAt: listing.lastSeenAt,
        status: "active",
        rawPayload: listing.rawPayload,
      },
    });
}

async function collectGiftListings(client: TelegramClient, giftId: string, commissionRate: number): Promise<void> {
  const seenAt = new Date();
  const seenSlugs = new Set<string>();
  const newListings: string[] = [];
  let offset = "";
  let fatalError: unknown = null;
  let paginationCompleted = false;

  try {
    let pageIdx = 0;
    do {
      const page = await fetchResaleStarGifts(client, giftId, offset, pageLimit);
      pageIdx++;

      for (const gift of page.gifts) {
        const listing = normalizeListing(giftId, gift, seenAt);
        if (!listing) {
          continue;
        }

        listingsScannedTotal.inc({ gift_id: giftId });
        seenSlugs.add(listing.slug);
        const isNewForPrice = await claimListing(listing.slug, listing.resalePriceStars);
        await upsertListing(listing);

        if (isNewForPrice) {
          listingsClaimedTotal.inc({ gift_id: giftId });
          logger.info(
            {
              slug: listing.slug,
              giftId: listing.giftId,
              priceStars: listing.resalePriceStars,
            },
            "Observed resale listing",
          );
          newListings.push(listing.slug);
        }
      }

      offset = page.nextOffset;
      if (offset.length > 0) {
        const pageJitter = Math.floor(Math.random() * 400);
        await new Promise((resolve) => setTimeout(resolve, 350 + Math.min(pageJitter, 150)));
      }
    } while (offset.length > 0);

    paginationCompleted = true;
    activeListingsGauge.set({ gift_id: giftId }, seenSlugs.size);
    logger.info(
      {
        giftId,
        pages: pageIdx,
        activeListings: seenSlugs.size,
        newListings: newListings.length,
      },
      "Gift resale sweep completed",
    );

    if (newListings.length > 0) {
      logger.debug({ giftId, count: newListings.length }, "Evaluating new listings after pagination");
      for (const slug of newListings) {
        await evaluateNewListing(client, slug, commissionRate);
      }
    }
  } catch (error) {
    if (isFatalRpcError(error)) {
      fatalError = error;
      logger.error(
        { giftId, err: describeFatalError(error) },
        "Fatal RPC error while fetching resale star gifts",
      );
      throw error;
    }
    logger.error({ giftId, err: error }, "Failed to fetch resale star gifts for giftId");
  } finally {
    if (fatalError !== null) {
      logger.warn({ giftId }, "Skipping inactive soft-mark due to fatal RPC error");
      return;
    }
    if (!paginationCompleted) {
      logger.warn({ giftId, seenCount: seenSlugs.size }, "Pagination incomplete, skipping inactive marking to avoid phantoms");
      return;
    }
    if (seenSlugs.size > 0) {
      await db
        .update(listings)
        .set({ status: "inactive", updatedAt: seenAt })
        .where(and(eq(listings.giftId, giftId), eq(listings.status, "active"), notInArray(listings.slug, [...seenSlugs])));
    } else {
      await db.update(listings).set({ status: "inactive", updatedAt: seenAt }).where(eq(listings.giftId, giftId));
    }
  }
}

async function evaluateNewListing(
  client: TelegramClient,
  slug: string,
  commissionRate: number,
): Promise<void> {
  const [listing] = await db
    .select()
    .from(listings)
    .where(eq(listings.slug, slug));

  if (!listing) {
    return;
  }

  const decision = await evaluateListing(listing, commissionRate, client);

  if (decision?.action === "BUY") {
    const a = decision.analysis;
    const jobId = await enqueuePurchase(listing.slug, listing.resalePriceStars);
    logger.info(
      {
        slug: listing.slug,
        priceStars: listing.resalePriceStars,
        jobId,
        discountPct: +a.discountFromFloorPercent.toFixed(1),
        expectedProfit: +a.expectedProfit.toFixed(0),
        marginPct: +a.expectedMarginPercent.toFixed(1),
      },
      "Purchase enqueued",
    );
    await sendNotification(
      `Profitable gift: ${slug} @ ${a.listingPrice} stars, discount ${a.discountFromFloorPercent.toFixed(1)}%, profit ${a.expectedProfit.toFixed(0)} stars. ${jobId ? `Purchase queued (${jobId})` : "Purchase skipped (buyer disabled)"}\n🔗 View gift: ${giftUrl(slug)}`,
    );
  }
}


export async function createCollectorSession(client: TelegramClient): Promise<number> {
  const permille = await getResaleCommissionPermille(client);
  return 1 - permille / 1000;
}

export async function runCollectorLoop(
  client: TelegramClient,
  commissionRate: number,
): Promise<void> {
  logger.info("Starting collector sweep loop");

  while (true) {
    try {
      await collectOnce(client, commissionRate);
      markSweepCompleted();
    } catch (error) {
      sweepsTotal.inc({ status: "failed" });
      if (isFatalRpcError(error)) {
        await notifyFatalAndExit(`Fatal RPC error in collector: ${describeFatalError(error)}`);
      }
      logger.error({ err: error }, "Collector sweep failed, will retry");
    }
    await new Promise((resolve) => setTimeout(resolve, env.POLL_INTERVAL_MS));
  }
}
