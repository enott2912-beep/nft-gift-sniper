import { Api, TelegramClient } from "telegram";
import BigInteger from "big-integer";
import pino from "pino";
import { env } from "../config/env.js";
import { db } from "../db/client.js";
import { and, eq } from "drizzle-orm";
import { listings, purchases, type Purchase } from "../db/schema/index.js";
import { buildResaleInvoice } from "../marketplaces/telegram-stars/tl.js";
import { fetchResaleStarGifts } from "../marketplaces/telegram-stars/client.js";
import { getResaleCommissionPermille } from "../marketplaces/telegram-stars/app-config.js";
import {
  asRecord,
  findResaleGiftBySlug,
  getResalePriceStars,
  toNumber,
  type ResaleGift,
} from "../marketplaces/telegram-stars/resale-scan.js";
import { sendNotification, giftUrl } from "../notifications/telegram.js";
import {
  assertCanPurchase,
  recordSpend,
  RiskRejectionError,
} from "../risk/risk-manager.js";
import { describeFatalError, isFatalRpcError } from "../watchdog.js";
import { getFloorPrice } from "../pricing/floor-price.js";

const logger = pino({ name: "stars-buyer" });

export type PaymentFormInfo = {
  formId: BigInteger.BigInteger;
  invoice: Api.TypeInputInvoice;
  totalStars: number;
};

export function extractInvoiceTotalStars(invoice: unknown): number {
  const record = asRecord(invoice);
  const prices = Array.isArray(record?.prices) ? record.prices : [];
  let total = 0;
  for (const item of prices) {
    const price = asRecord(item);
    const amount = toNumber(price?.amount);
    if (amount !== null) total += amount;
  }
  return total;
}

export function extractPaymentFormId(result: unknown): BigInteger.BigInteger {
  const record = asRecord(result);
  const raw = record?.formId ?? 0;
  if (typeof raw === "bigint") return BigInteger(raw.toString());
  if (typeof raw === "number") return BigInteger(raw);
  if (typeof raw === "string") return BigInteger(raw);
  return BigInteger(String(raw));
}

export async function getPaymentForm(
  client: TelegramClient,
  slug: string,
): Promise<PaymentFormInfo> {
  const invoice = buildResaleInvoice(
    slug,
    new Api.InputPeerSelf(),
  ) as unknown as Api.TypeInputInvoice;

  const result = await client.invoke(
    new Api.payments.GetPaymentForm({ invoice }) as never,
  );

  const formId = extractPaymentFormId(result);
  const totalStars = extractInvoiceTotalStars(
    asRecord(result)?.invoice,
  );

  return { formId, invoice, totalStars };
}

export async function sendStarsForm(
  client: TelegramClient,
  formId: BigInteger.BigInteger,
  invoice: Api.TypeInputInvoice,
): Promise<unknown> {
  return client.invoke(
    new Api.payments.SendStarsForm({ formId, invoice }) as never,
  );
}

async function recheckListing(
  client: TelegramClient,
  slug: string,
): Promise<{ giftId: string; resalePriceStars: number }> {
  const [listing] = await db
    .select()
    .from(listings)
    .where(and(eq(listings.slug, slug), eq(listings.status, "active")));

  if (!listing) {
    throw new RiskRejectionError(`Listing ${slug} is no longer active`);
  }

  let offset = "";
  let found: ResaleGift | undefined;

  try {
    do {
      const page = await fetchResaleStarGifts(client, listing.giftId, offset, 50);
      found = findResaleGiftBySlug(page.gifts, slug);
      if (found) break;
      offset = page.nextOffset;
    } while (offset.length > 0);
  } catch (error) {
    if (isFatalRpcError(error)) {
      logger.error({ slug, err: describeFatalError(error) }, "Fatal RPC error during listing recheck");
      throw error;
    }
    throw error;
  }

  if (!found) {
    throw new RiskRejectionError(`Listing ${slug} no longer present on the resale market`);
  }

  const livePrice = getResalePriceStars(found);
  if (livePrice !== listing.resalePriceStars) {
    throw new RiskRejectionError(
      `Price changed for ${slug}: expected ${listing.resalePriceStars}, now ${livePrice}`,
    );
  }

  return { giftId: listing.giftId, resalePriceStars: listing.resalePriceStars };
}

export async function purchaseResaleGift(
  client: TelegramClient,
  slug: string,
  expectedPriceStars: number,
): Promise<Purchase> {
  if (!env.BUYER_ENABLED) {
    throw new Error("Buyer disabled (BUYER_ENABLED=false)");
  }

  await assertCanPurchase(expectedPriceStars);

  let listing: { giftId: string; resalePriceStars: number };
  try {
    listing = await recheckListing(client, slug);
  } catch (error) {
    if (isFatalRpcError(error)) throw error;
    throw error;
  }

  // Re-verify floor hasn't dropped since enqueue
  const commissionPermille = await getResaleCommissionPermille(client);
  const commissionRate = 1 - commissionPermille / 1000;
  const liveFloorResult = await getFloorPrice(
    { giftId: listing.giftId, excludeSlug: slug },
    commissionRate,
  );

  if (liveFloorResult.floorPrice !== null && listing.resalePriceStars >= liveFloorResult.floorPrice) {
    throw new RiskRejectionError(
      `Candidate ${slug} price ${listing.resalePriceStars} no longer below floor ${liveFloorResult.floorPrice}`,
    );
  }

  let form: PaymentFormInfo;
  try {
    form = await getPaymentForm(client, slug);
  } catch (error) {
    if (isFatalRpcError(error)) {
      logger.error({ slug, err: describeFatalError(error) }, "Fatal RPC error while fetching payment form");
      throw error;
    }
    throw error;
  }

  if (form.totalStars !== expectedPriceStars) {
    throw new RiskRejectionError(
      `Payment form price mismatch for ${slug}: expected ${expectedPriceStars}, form ${form.totalStars}`,
    );
  }

  await sendNotification(
    `Purchase submitted: ${slug} for ${expectedPriceStars} stars\n🔗 View gift: ${giftUrl(slug)}`,
  );

  let result: unknown;
  try {
    result = await sendStarsForm(client, form.formId, form.invoice);
  } catch (error) {
    if (isFatalRpcError(error)) {
      logger.error({ slug, err: describeFatalError(error) }, "Fatal RPC error while sending Stars form");
      throw error;
    }
    throw error;
  }
  const updates = asRecord(result);

  await recordSpend(expectedPriceStars);

  const [purchase] = await db
    .insert(purchases)
    .values({
      slug,
      giftId: listing.giftId,
      priceStars: expectedPriceStars,
      status: "completed",
      paymentFormId: String(form.formId),
      telegramUpdateId: String(updates?.id ?? ""),
      rawPayload: {
        className: updates?.className ?? null,
      },
    })
    .returning();

  logger.info(
    { slug, priceStars: expectedPriceStars, formId: String(form.formId) },
    "Purchase completed",
  );

  return purchase;
}