import pino from "pino";
import { env } from "../config/env.js";
import { redis } from "../redis/client.js";
import { purchaseQueue } from "../redis/queues.js";
import { dayKey, hourKey, LOCK_KEY } from "../risk/risk-manager.js";
import { getWatchdogSilenceSeconds } from "../watchdog.js";
import {
  watchdogSilenceSeconds,
  bullmqJobsGauge,
  riskLockHeldGauge,
  riskPurchasesHourCurrentGauge,
  riskPurchasesHourLimitGauge,
  starsSpentDayGauge,
  starsSpentHourGauge,
  starsLimitDayGauge,
  starsLimitPurchaseGauge,
  redisPingLatency,
  redisConnected,
} from "./registry.js";

const logger = pino({ name: "metrics-poller" });
let pollInterval: NodeJS.Timeout | null = null;

async function withTimeout<T>(promise: Promise<T>, ms = 1000): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Poller timeout")), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timer!);
  }
}

export async function pollMetricsOnce(): Promise<void> {
  // Static / Config Gauges
  starsLimitDayGauge.set(env.MAX_STARS_PER_DAY ?? 0);
  starsLimitPurchaseGauge.set(env.MAX_STARS_PER_PURCHASE ?? 0);
  riskPurchasesHourLimitGauge.set(env.MAX_PURCHASES_PER_HOUR);

  // Watchdog Silence
  watchdogSilenceSeconds.set(getWatchdogSilenceSeconds());

  // Redis & Risk Gauges
  try {
    const pingStart = Date.now();
    await withTimeout(redis.ping(), 1000);
    const pingSeconds = (Date.now() - pingStart) / 1000;
    redisPingLatency.set(pingSeconds);
    redisConnected.set(1);

    const [daySpendRaw, hourPurchasesRaw, lockExists] = await Promise.all([
      withTimeout(redis.get(dayKey()), 1000).catch(() => null),
      withTimeout(redis.get(hourKey()), 1000).catch(() => null),
      withTimeout(redis.exists(LOCK_KEY), 1000).catch(() => 0),
    ]);

    starsSpentDayGauge.set(Number(daySpendRaw ?? 0));
    riskPurchasesHourCurrentGauge.set(Number(hourPurchasesRaw ?? 0));
    riskLockHeldGauge.set(lockExists === 1 ? 1 : 0);
  } catch (error) {
    redisConnected.set(0);
    logger.debug({ err: error }, "Failed to update Redis/Risk metrics in poller");
  }

  // BullMQ Queue Gauges
  try {
    const counts = await withTimeout(
      purchaseQueue.getJobCounts("waiting", "active", "completed", "failed", "delayed"),
      1000,
    );
    bullmqJobsGauge.set({ state: "waiting" }, counts.waiting ?? 0);
    bullmqJobsGauge.set({ state: "active" }, counts.active ?? 0);
    bullmqJobsGauge.set({ state: "completed" }, counts.completed ?? 0);
    bullmqJobsGauge.set({ state: "failed" }, counts.failed ?? 0);
    bullmqJobsGauge.set({ state: "delayed" }, counts.delayed ?? 0);
  } catch (error) {
    logger.debug({ err: error }, "Failed to update BullMQ queue counts in poller");
  }
}

export function startMetricsPoller(intervalMs = 5000): NodeJS.Timeout {
  if (pollInterval) {
    return pollInterval;
  }

  // Initial immediate poll
  void pollMetricsOnce();

  const timer = setInterval(() => {
    void pollMetricsOnce();
  }, intervalMs);

  timer.unref();
  pollInterval = timer;
  return timer;
}

export function stopMetricsPoller(): void {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}
