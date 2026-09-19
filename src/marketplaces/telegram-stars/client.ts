import pino from "pino";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { env } from "../../config/env.js";
import { sendNotification } from "../../notifications/telegram.js";
import { GetResaleStarGiftsRequest, performTlRegistration } from "./tl.js";

const logger = pino({ name: "telegram-client" });

export type ResaleGiftPage = {
  gifts: unknown[];
  nextOffset: string;
};

export function createTelegramClient(sessionString = env.TELEGRAM_SESSION_STRING): TelegramClient {
  performTlRegistration();
  return new TelegramClient(new StringSession(sessionString), env.TELEGRAM_API_ID, env.TELEGRAM_API_HASH, {
    connectionRetries: 5,
    floodSleepThreshold: 20,
  });
}

export async function fetchResaleStarGifts(
  client: TelegramClient,
  giftId: string,
  offset: string,
  limit: number,
): Promise<ResaleGiftPage> {
  try {
    const result = await client.invoke(new GetResaleStarGiftsRequest({ giftId, offset, limit }) as never);
    const response = result as { gifts?: unknown[]; nextOffset?: string };
    return {
      gifts: response.gifts ?? [],
      nextOffset: response.nextOffset ?? "",
    };
  } catch (err: any) {
    const isFlood = err?.errorMessage?.startsWith("FLOOD_WAIT_") || Boolean(err?.seconds);
    if (isFlood) {
      const waitSec = Number(err.seconds) || Number(err.errorMessage?.replace("FLOOD_WAIT_", "")) || 10;
      logger.warn({ giftId, waitSec }, "Telegram FLOOD_WAIT received on fetchResaleStarGifts");
      if (waitSec >= 15) {
        await sendNotification(`⚠️ Telegram FLOOD_WAIT ${waitSec}s on gift ${giftId}. Sleeping for cooldown.`);
      }
      await new Promise((resolve) => setTimeout(resolve, (waitSec + 2) * 1000));
      const retryResult = await client.invoke(new GetResaleStarGiftsRequest({ giftId, offset, limit }) as never);
      const retryResponse = retryResult as { gifts?: unknown[]; nextOffset?: string };
      return {
        gifts: retryResponse.gifts ?? [],
        nextOffset: retryResponse.nextOffset ?? "",
      };
    }
    throw err;
  }
}

export async function fetchCatalogStarGifts(client: TelegramClient): Promise<unknown[]> {
  const { GetStarGiftsRequest } = await import("./tl.js");
  const result = await client.invoke(new GetStarGiftsRequest() as never);
  const response = result as { gifts?: unknown[] };
  return response.gifts ?? [];
}
