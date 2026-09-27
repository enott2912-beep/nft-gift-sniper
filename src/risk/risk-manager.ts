import { env } from "../config/env.js";
import { redis } from "../redis/client.js";
import {
  riskRejectionsTotal,
  riskLockHeldGauge,
  starsSpentTotal,
} from "../metrics/index.js";

export const DAY_KEY_PREFIX = "risk:day:";
export const HOUR_KEY_PREFIX = "risk:hour:";
export const LOCK_KEY = "buyer:purchase-lock";

export class RiskRejectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RiskRejectionError";
  }
}

export function dayKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${DAY_KEY_PREFIX}${y}-${m}-${d}`;
}

export function hourKey(date = new Date()): string {
  const h = String(date.getUTCHours()).padStart(2, "0");
  return `${HOUR_KEY_PREFIX}${dayKey(date)}-${h}`;
}


export async function assertWithinPerPurchaseLimit(priceStars: number): Promise<void> {
  if (env.MAX_STARS_PER_PURCHASE !== undefined && priceStars > env.MAX_STARS_PER_PURCHASE) {
    riskRejectionsTotal.inc({ check: "per_purchase" });
    throw new RiskRejectionError(
      `Price ${priceStars} stars exceeds MAX_STARS_PER_PURCHASE (${env.MAX_STARS_PER_PURCHASE})`,
    );
  }
}

export async function assertWithinPerDayLimit(priceStars: number): Promise<void> {
  if (env.MAX_STARS_PER_DAY === undefined) return;
  const current = Number((await redis.get(dayKey())) ?? 0);
  if (current + priceStars > env.MAX_STARS_PER_DAY) {
    riskRejectionsTotal.inc({ check: "per_day" });
    throw new RiskRejectionError(
      `Daily spend ${current} + ${priceStars} stars would exceed MAX_STARS_PER_DAY (${env.MAX_STARS_PER_DAY})`,
    );
  }
}

export async function assertWithinPurchasesPerHour(): Promise<void> {
  const current = Number((await redis.get(hourKey())) ?? 0);
  if (current >= env.MAX_PURCHASES_PER_HOUR) {
    riskRejectionsTotal.inc({ check: "per_hour" });
    throw new RiskRejectionError(
      `Purchases this hour (${current}) already at MAX_PURCHASES_PER_HOUR (${env.MAX_PURCHASES_PER_HOUR})`,
    );
  }
}

export async function assertCanPurchase(priceStars: number): Promise<void> {
  await assertWithinPerPurchaseLimit(priceStars);
  await assertWithinPerDayLimit(priceStars);
  await assertWithinPurchasesPerHour();
}

export async function recordSpend(priceStars: number): Promise<void> {
  const dKey = dayKey();
  const hKey = hourKey();
  const dayRemainingSeconds = secondsUntilNextDay();
  const hourRemainingSeconds = secondsUntilNextHour();

  await redis.multi()
    .incrby(dKey, priceStars)
    .expire(dKey, dayRemainingSeconds)
    .incrby(hKey, 1)
    .expire(hKey, hourRemainingSeconds)
    .exec();

  starsSpentTotal.inc(priceStars);
}

export async function withPurchaseLock<T>(fn: () => Promise<T>): Promise<T> {
  const acquired = await redis.set(LOCK_KEY, "1", "EX", 120, "NX");
  if (acquired !== "OK") {
    riskRejectionsTotal.inc({ check: "lock_held" });
    throw new RiskRejectionError("Another purchase is in progress (lock held)");
  }

  riskLockHeldGauge.set(1);
  try {
    return await fn();
  } finally {
    riskLockHeldGauge.set(0);
    await redis.del(LOCK_KEY);
  }
}

function secondsUntilNextDay(): number {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.max(1, Math.floor((next.getTime() - now.getTime()) / 1000));
}

function secondsUntilNextHour(): number {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours() + 1));
  return Math.max(1, Math.floor((next.getTime() - now.getTime()) / 1000));
}