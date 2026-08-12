import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { env } from "../../config/env.js";
import { GetResaleStarGiftsRequest, performTlRegistration } from "./tl.js";

export type ResaleGiftPage = {
  gifts: unknown[];
  nextOffset: string;
};

export function createTelegramClient(sessionString = env.TELEGRAM_SESSION_STRING): TelegramClient {
  performTlRegistration();
  return new TelegramClient(new StringSession(sessionString), env.TELEGRAM_API_ID, env.TELEGRAM_API_HASH, {
    connectionRetries: 5,
  });
}

export async function fetchResaleStarGifts(
  client: TelegramClient,
  giftId: string,
  offset: string,
  limit: number,
): Promise<ResaleGiftPage> {
  const result = await client.invoke(new GetResaleStarGiftsRequest({ giftId, offset, limit }) as never);

  const response = result as { gifts?: unknown[]; nextOffset?: string };

  return {
    gifts: response.gifts ?? [],
    nextOffset: response.nextOffset ?? "",
  };
}

export async function fetchCatalogStarGifts(client: TelegramClient): Promise<unknown[]> {
  const { GetStarGiftsRequest } = await import("./tl.js");
  const result = await client.invoke(new GetStarGiftsRequest() as never);
  const response = result as { gifts?: unknown[] };
  return response.gifts ?? [];
}
