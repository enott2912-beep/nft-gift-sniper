import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockRedis, mockSendNotification } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const mockRedis = {
    set: vi.fn((key: string, _val: string, _ex: string, _ttl: number, nx: string) => {
      if (nx === "NX" && store.has(key)) {
        return Promise.resolve(null);
      }
      store.set(key, "1");
      return Promise.resolve("OK");
    }),
    store,
  };
  const mockSendNotification = vi.fn().mockResolvedValue(undefined);
  return { mockRedis, mockSendNotification };
});

vi.mock("../src/redis/client.js", () => ({
  redis: mockRedis,
  closeRedis: vi.fn(),
}));

vi.mock("../src/notifications/telegram.js", () => ({
  sendNotification: mockSendNotification,
}));

vi.mock("../src/config/env.js", () => ({
  env: {
    SWEEP_WATCHDOG_MAX_SILENCE_MS: 1000,
    WATCHDOG_FATAL_RESTART_DELAY_MS: 10,
  },
}));

import {
  isFatalRpcError,
  isTerminalAuthError,
  describeFatalError,
  startSweepWatchdog,
  stopSweepWatchdog,
  markSweepCompleted,
  notifyFatalAndExit,
} from "../src/watchdog.js";

describe("Watchdog: error pattern detection", () => {
  it("should detect all fatal RPC error patterns in message", () => {
    const patterns = [
      "SESSION_REVOKED",
      "SESSION_EXPIRED",
      "AUTH_KEY_UNREGISTERED",
      "AUTH_KEY_INVALID",
      "AUTH_KEY_DUPLICATED",
      "USER_DEACTIVATED",
    ];

    for (const pattern of patterns) {
      expect(isFatalRpcError(new Error(`MTProto failed: ${pattern}`))).toBe(true);
    }
  });

  it("should detect fatal patterns in errorMessage property and cause", () => {
    expect(isFatalRpcError({ errorMessage: "SESSION_REVOKED" })).toBe(true);
    expect(
      isFatalRpcError(
        new Error("Wrapper error", {
          cause: new Error("Underlying AUTH_KEY_INVALID"),
        }),
      ),
    ).toBe(true);
  });

  it("should return false for transient or non-fatal errors", () => {
    expect(isFatalRpcError(new Error("FLOOD_WAIT_30"))).toBe(false);
    expect(isFatalRpcError(new Error("ETIMEDOUT"))).toBe(false);
    expect(isFatalRpcError(new Error("ECONNRESET"))).toBe(false);
    expect(isFatalRpcError("random string error")).toBe(false);
    expect(isFatalRpcError(null)).toBe(false);
  });

  it("isTerminalAuthError should distinguish terminal from restartable errors", () => {
    expect(isTerminalAuthError(new Error("SESSION_REVOKED"))).toBe(true);
    expect(isTerminalAuthError(new Error("AUTH_KEY_INVALID"))).toBe(true);
    // AUTH_KEY_DUPLICATED is fatal but restartable (not terminal session dead)
    expect(isTerminalAuthError(new Error("AUTH_KEY_DUPLICATED"))).toBe(false);
  });

  it("describeFatalError should format and truncate messages to 200 chars", () => {
    const error = new Error("Simple error message");
    expect(describeFatalError(error)).toBe("Simple error message");

    const longError = new Error("x".repeat(300));
    expect(describeFatalError(longError).length).toBe(200);
  });
});

describe("Watchdog: sweep watchdog timer", () => {
  afterEach(() => {
    stopSweepWatchdog();
  });

  it("should start and stop timer without unhandled errors", () => {
    const timer = startSweepWatchdog();
    expect(timer).toBeDefined();

    expect(() => markSweepCompleted()).not.toThrow();

    expect(() => stopSweepWatchdog()).not.toThrow();
  });
});

describe("Watchdog: notifyFatalAndExit", () => {
  it("should send notification and exit on non-terminal fatal error", async () => {
    vi.useFakeTimers();
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);

    const promise = notifyFatalAndExit("SWEEP_TIMEOUT_RESTART");

    await vi.advanceTimersByTimeAsync(400000);
    await promise;

    expect(mockRedis.set).toHaveBeenCalledWith(
      "watchdog:last-fatal-notify",
      "1",
      "EX",
      3600,
      "NX",
    );
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.stringContaining("SWEEP_TIMEOUT_RESTART"),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);

    exitSpy.mockRestore();
    vi.useRealTimers();
  });
});
