import pino from "pino";
import { env } from "./config/env.js";
import { redis } from "./redis/client.js";
import { sendNotification } from "./notifications/telegram.js";
import { mtprotoRpcErrorsTotal } from "./metrics/index.js";

const logger = pino({ name: "watchdog" });

const FATAL_NOTIFY_THROTTLE_SECONDS = 3600;
const NOTIFY_KEY = "watchdog:last-fatal-notify";

const FATAL_RPC_PATTERNS = [
  "SESSION_REVOKED",
  "SESSION_EXPIRED",
  "AUTH_KEY_UNREGISTERED",
  "AUTH_KEY_INVALID",
  "AUTH_KEY_DUPLICATED",
  "USER_DEACTIVATED",
] as const;

export class FatalRpcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FatalRpcError";
  }
}

let lastSweepCompletedAt = Date.now();
let exiting = false;
let activeWatchdogTimer: NodeJS.Timeout | null = null;

export function getWatchdogSilenceSeconds(): number {
  return Math.max(0, Math.floor((Date.now() - lastSweepCompletedAt) / 1000));
}


function errorTexts(error: unknown, seen = new Set<unknown>()): string[] {
  if (typeof error !== "object" || error === null) {
    return [String(error)];
  }
  if (seen.has(error)) return [];
  seen.add(error);

  const record = error as Record<string, unknown>;
  const parts: string[] = [
    error instanceof Error ? error.message : "",
    typeof record.errorMessage === "string" ? record.errorMessage : "",
    record.code !== undefined && record.code !== null ? String(record.code) : "",
  ];

  const cause = (record.cause ?? (error instanceof Error ? (error as Error).cause : undefined)) as unknown;
  if (cause !== undefined && cause !== null) {
    parts.push(...errorTexts(cause, seen));
  }

  return parts;
}

export function isFatalRpcError(error: unknown): boolean {
  const texts = errorTexts(error).join(" ");
  return FATAL_RPC_PATTERNS.some((pattern) => texts.includes(pattern));
}

const TERMINAL_AUTH_PATTERNS = [
  "SESSION_REVOKED",
  "SESSION_EXPIRED",
  "AUTH_KEY_UNREGISTERED",
  "AUTH_KEY_INVALID",
  "USER_DEACTIVATED",
] as const;

export function isTerminalAuthError(error: unknown): boolean {
  const texts = errorTexts(error).join(" ");
  return TERMINAL_AUTH_PATTERNS.some((pattern) => texts.includes(pattern));
}

export function describeFatalError(error: unknown): string {
  const texts = errorTexts(error).filter((text) => text.length > 0);
  const summary = texts.join(" | ") || String(error);
  return summary.slice(0, 200);
}

export async function notifyFatalAndExit(reason: string): Promise<never> {
  if (exiting) {
    process.exit(1);
  }
  exiting = true;
  stopSweepWatchdog();

  const isTerminal = isTerminalAuthError(reason);
  mtprotoRpcErrorsTotal.inc({ pattern: isTerminal ? "TERMINAL_AUTH" : "FATAL_RPC", fatal: "true" });
  logger.fatal(
    { reason, isTerminal },
    isTerminal
      ? "Terminal authentication failure detected (session revoked/invalid). Halting loop."
      : "Fatal condition detected, exiting for supervised restart",
  );

  let notified = false;
  try {
    const first = await redis.set(NOTIFY_KEY, "1", "EX", FATAL_NOTIFY_THROTTLE_SECONDS, "NX");
    notified = first === "OK";
  } catch (error) {
    logger.warn({ err: error }, "Failed to check notification throttle in Redis, will notify");
    notified = true;
  }

  if (notified) {
    const msg = isTerminal
      ? `🚨 Sniper STOPPED: MTProto session revoked or invalid (${reason}). Manual re-login required via npm run auth:login.`
      : `Sniper fatal stop (container will restart): ${reason}`;
    await sendNotification(msg);
  } else {
    logger.info({ reason }, "Fatal notification suppressed by throttle");
  }

  if (isTerminal) {
    // Park the process to prevent Docker restart: unless-stopped from hammering Telegram servers
    logger.error("Entering dormant parking state to prevent restart thrashing. Operator must re-authenticate.");
    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 3600_000));
      try {
        await sendNotification(`🚨 Sniper remains stopped: manual Telegram session re-login is still required (${reason}).`);
      } catch (error) {
        logger.warn({ err: error }, "Failed to send terminal auth reminder");
      }
    }
  }

  await new Promise((resolve) => setTimeout(resolve, env.WATCHDOG_FATAL_RESTART_DELAY_MS));
  process.exit(1);
}

export function markSweepCompleted(): void {
  lastSweepCompletedAt = Date.now();
}

export function startSweepWatchdog(): NodeJS.Timeout {
  lastSweepCompletedAt = Date.now();
  const maxSilenceMs = env.SWEEP_WATCHDOG_MAX_SILENCE_MS;

  if (activeWatchdogTimer) clearInterval(activeWatchdogTimer);

  const timer = setInterval(() => {
    const silentForMs = Date.now() - lastSweepCompletedAt;
    if (silentForMs > maxSilenceMs) {
      logger.error(
        { silentForMs, gap: silentForMs, maxSilenceMs },
        "Sweep watchdog threshold exceeded",
      );
      void notifyFatalAndExit(
        `No completed marketplace sweep for ${Math.round(silentForMs / 1000)}s (limit ${Math.round(maxSilenceMs / 1000)}s)`,
      );
    }
  }, 60_000);

  timer.unref();
  activeWatchdogTimer = timer;
  return timer;
}

export function stopSweepWatchdog(): void {
  if (activeWatchdogTimer) {
    clearInterval(activeWatchdogTimer);
    activeWatchdogTimer = null;
  }
}
