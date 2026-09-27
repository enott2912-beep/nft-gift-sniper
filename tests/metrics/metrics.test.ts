import { describe, it, expect, afterAll } from "vitest";
import http from "node:http";
import {
  register,
  createMetricsServer,
  startMetricsServer,
  stopMetricsServer,
  sweepsTotal,
  evaluationsTotal,
  decisionsTotal,
  watchdogSilenceSeconds,
} from "../../src/metrics/index.js";
import { pollMetricsOnce } from "../../src/metrics/poller.js";

describe("Prometheus Metrics & Exporter", () => {
  afterAll(async () => {
    await stopMetricsServer();
  });

  it("registers application metrics and handles increments", async () => {
    sweepsTotal.inc({ status: "completed" });
    evaluationsTotal.inc();
    decisionsTotal.inc({ action: "buy", reason: "profitable" });
    decisionsTotal.inc({ action: "skip", reason: "margin_below_min" });
    watchdogSilenceSeconds.set(42);

    const metricsText = await register.metrics();
    expect(metricsText).toContain("sniper_sweeps_total");
    expect(metricsText).toContain("sniper_evaluations_total");
    expect(metricsText).toContain("sniper_decisions_total");
    expect(metricsText).toContain("sniper_sweep_watchdog_silence_seconds");
    expect(metricsText).toContain('action="buy"');
    expect(metricsText).toContain('reason="profitable"');
  });

  it("serves Prometheus exposition on /metrics", async () => {
    const testPort = 19464;
    const server = await startMetricsServer(testPort);
    expect(server.listening).toBe(true);

    const res = await fetch(`http://127.0.0.1:${testPort}/metrics`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");

    const body = await res.text();
    expect(body).toContain("sniper_sweeps_total");
    expect(body).toContain("process_cpu_user_seconds_total");

    await stopMetricsServer();
  });

  it("serves health status on /healthz and /health", async () => {
    const testPort = 19465;
    await startMetricsServer(testPort);

    const res = await fetch(`http://127.0.0.1:${testPort}/healthz`);
    expect(res.status).toBe(200);
    const data = await res.json() as { status: string };
    expect(data.status).toBe("ok");

    const res2 = await fetch(`http://127.0.0.1:${testPort}/health`);
    expect(res2.status).toBe(200);

    const notFound = await fetch(`http://127.0.0.1:${testPort}/unknown`);
    expect(notFound.status).toBe(404);

    await stopMetricsServer();
  });

  it("executes metrics poller without unhandled exceptions", async () => {
    await expect(pollMetricsOnce()).resolves.toBeUndefined();
  });
});
