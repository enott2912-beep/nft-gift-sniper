import { Api, TelegramClient } from "telegram";
import pino from "pino";
import { env } from "../../config/env.js";
import { isFatalRpcError } from "../../watchdog.js";

const logger = pino({ name: "app-config" });

const DEFAULT_COMMISSION_PERMILLE = 800;

let cachedCommissionPermille: number | null = null;

export function _resetCachedCommissionPermille(): void {
  cachedCommissionPermille = null;
}

export async function getResaleCommissionPermille(
  client: TelegramClient,
): Promise<number> {
  if (cachedCommissionPermille !== null) {
    return cachedCommissionPermille;
  }

  try {
    const result = await client.invoke(
      new Api.help.GetAppConfig({ hash: 0 }),
    );

    if (result.className === "help.AppConfig") {
      const permille = extractJsonNumber(
        result.config,
        "stars_stargift_resale_commission_permille",
      );

      if (permille !== null) {
        cachedCommissionPermille = permille;
        logger.info(
          { permille, sellerSharePercent: (permille / 10).toFixed(1), feePercent: ((1000 - permille) / 10).toFixed(1) },
          "Resale commission from Telegram app config (seller share permille)",
        );
        return permille;
      }
    }

    logger.warn(
      "stars_stargift_resale_commission_permille not found in app config",
    );
  } catch (error) {
    if (isFatalRpcError(error)) {
      throw error;
    }
    logger.warn({ err: error }, "Failed to fetch app config from Telegram");
  }

  const fallback = env.RESALE_COMMISSION_PERMILLE ?? DEFAULT_COMMISSION_PERMILLE;
  cachedCommissionPermille = fallback;
  logger.info({ permille: fallback }, "Using fallback resale commission");
  return fallback;
}

export function getCommissionRate(): number {
  const permille = cachedCommissionPermille ?? DEFAULT_COMMISSION_PERMILLE;
  return 1 - permille / 1000;
}

function extractJsonNumber(
  jsonValue: Api.TypeJSONValue,
  targetKey: string,
): number | null {
  if (jsonValue.className !== "JsonObject") return null;

  for (const entry of jsonValue.value) {
    if (entry.key === targetKey) {
      if (entry.value.className === "JsonNumber") {
        return entry.value.value;
      }
      return null;
    }
  }

  return null;
}
