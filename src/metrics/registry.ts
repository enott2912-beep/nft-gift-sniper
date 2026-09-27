import client from "prom-client";

export const register = new client.Registry();

client.collectDefaultMetrics({ register, prefix: "process_" });

// --- App & Sweep Watchdog ---
export const watchdogSilenceSeconds = new client.Gauge({
  name: "sniper_sweep_watchdog_silence_seconds",
  help: "Seconds since the last completed gift sweep was marked",
  registers: [register],
});

export const sweepsTotal = new client.Counter({
  name: "sniper_sweeps_total",
  help: "Total marketplace gift sweeps attempted",
  labelNames: ["status"] as const,
  registers: [register],
});

export const sweepDuration = new client.Histogram({
  name: "sniper_sweep_duration_seconds",
  help: "Duration of individual gift sweep in seconds",
  labelNames: ["gift_id"] as const,
  buckets: [0.5, 1, 2, 5, 10, 20, 30, 60],
  registers: [register],
});

export const fullSweepDuration = new client.Histogram({
  name: "sniper_full_sweep_duration_seconds",
  help: "Duration of the full multi-gift sweep cycle in seconds",
  buckets: [5, 10, 20, 30, 60, 120, 300],
  registers: [register],
});

// --- Marketplace Activity ---
export const listingsScannedTotal = new client.Counter({
  name: "sniper_listings_scanned_total",
  help: "Total resale listings normalized and scanned",
  labelNames: ["gift_id"] as const,
  registers: [register],
});

export const activeListingsGauge = new client.Gauge({
  name: "sniper_active_listings",
  help: "Number of active resale listings observed in last sweep",
  labelNames: ["gift_id"] as const,
  registers: [register],
});

export const listingsClaimedTotal = new client.Counter({
  name: "sniper_listings_claimed_total",
  help: "New listings claimed in Redis deduplicator",
  labelNames: ["gift_id"] as const,
  registers: [register],
});

export const catalogGiftsMonitored = new client.Gauge({
  name: "sniper_catalog_gifts_monitored",
  help: "Total number of limited gift types currently monitored in catalog",
  registers: [register],
});

// --- Strategy & Decisions ---
export const evaluationsTotal = new client.Counter({
  name: "sniper_evaluations_total",
  help: "Total candidate listings evaluated by strategy engine",
  registers: [register],
});

export const decisionsTotal = new client.Counter({
  name: "sniper_decisions_total",
  help: "Strategy decisions categorized by action and reason",
  labelNames: ["action", "reason"] as const,
  registers: [register],
});

export const staleFloorRejections = new client.Counter({
  name: "sniper_stale_floor_rejections_total",
  help: "Candidates rejected due to stale floor lot during live re-check",
  labelNames: ["reason"] as const,
  registers: [register],
});

export const candidateDiscountPercent = new client.Histogram({
  name: "sniper_candidate_discount_percent",
  help: "Observed discount percentage below floor for evaluated listings",
  buckets: [5, 10, 15, 20, 25, 30, 40, 50, 75],
  registers: [register],
});

// --- Stars Spend & Purchases ---
export const starsSpentTotal = new client.Counter({
  name: "sniper_stars_spent_total",
  help: "Cumulative Telegram Stars spent on resale purchases",
  registers: [register],
});

export const starsSpentDayGauge = new client.Gauge({
  name: "sniper_stars_spent_day",
  help: "Stars spent in current UTC day window",
  registers: [register],
});

export const starsSpentHourGauge = new client.Gauge({
  name: "sniper_stars_spent_hour",
  help: "Stars spent in current UTC hour window",
  registers: [register],
});

export const starsLimitDayGauge = new client.Gauge({
  name: "sniper_stars_limit_day",
  help: "Configured MAX_STARS_PER_DAY ceiling (0 if unlimited)",
  registers: [register],
});

export const starsLimitPurchaseGauge = new client.Gauge({
  name: "sniper_stars_limit_purchase",
  help: "Configured MAX_STARS_PER_PURCHASE ceiling (0 if unlimited)",
  registers: [register],
});

export const purchasesTotal = new client.Counter({
  name: "sniper_purchases_total",
  help: "Purchase executions by status",
  labelNames: ["status"] as const,
  registers: [register],
});

export const buyerDuration = new client.Histogram({
  name: "sniper_buyer_duration_seconds",
  help: "Latency of purchase pipeline stages in seconds",
  labelNames: ["phase"] as const,
  buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10],
  registers: [register],
});

// --- Risk Manager & BullMQ Queue ---
export const bullmqJobsGauge = new client.Gauge({
  name: "sniper_bullmq_jobs",
  help: "Count of jobs in buyer queue by state",
  labelNames: ["state"] as const,
  registers: [register],
});

export const riskLockHeldGauge = new client.Gauge({
  name: "sniper_risk_lock_held",
  help: "Whether buyer:purchase-lock mutex is active (1 or 0)",
  registers: [register],
});

export const riskPurchasesHourCurrentGauge = new client.Gauge({
  name: "sniper_risk_purchases_hour_current",
  help: "Purchases executed in current UTC hour",
  registers: [register],
});

export const riskPurchasesHourLimitGauge = new client.Gauge({
  name: "sniper_risk_purchases_hour_limit",
  help: "Configured MAX_PURCHASES_PER_HOUR limit",
  registers: [register],
});

export const riskRejectionsTotal = new client.Counter({
  name: "sniper_risk_rejections_total",
  help: "Risk manager check rejections",
  labelNames: ["check"] as const,
  registers: [register],
});

// --- Telegram MTProto Health ---
export const mtprotoConnectionStatus = new client.Gauge({
  name: "sniper_mtproto_connection_status",
  help: "MTProto client connection state (1=connected, 0=disconnected)",
  registers: [register],
});

export const mtprotoRpcErrorsTotal = new client.Counter({
  name: "sniper_mtproto_rpc_errors_total",
  help: "MTProto RPC errors encountered",
  labelNames: ["pattern", "fatal"] as const,
  registers: [register],
});

export const mtprotoFloodWaitEventsTotal = new client.Counter({
  name: "sniper_mtproto_flood_wait_events_total",
  help: "Count of FLOOD_WAIT exceptions encountered",
  registers: [register],
});

export const mtprotoFloodWaitSecondsTotal = new client.Counter({
  name: "sniper_mtproto_flood_wait_seconds_total",
  help: "Cumulative seconds forced into MTProto cooldown",
  registers: [register],
});

export const mtprotoFloodWaitCurrentSeconds = new client.Gauge({
  name: "sniper_mtproto_flood_wait_current_seconds",
  help: "Active FLOOD_WAIT cooldown remaining in seconds",
  registers: [register],
});

// --- Database & Redis Health ---
export const dbPoolConnections = new client.Gauge({
  name: "sniper_db_pool_connections",
  help: "Postgres connection pool state (active, idle, total)",
  labelNames: ["state"] as const,
  registers: [register],
});

export const redisPingLatency = new client.Gauge({
  name: "sniper_redis_ping_latency_seconds",
  help: "Round-trip Redis ping latency in seconds",
  registers: [register],
});

export const redisConnected = new client.Gauge({
  name: "sniper_redis_connected",
  help: "Redis client connection state (1=connected, 0=disconnected)",
  registers: [register],
});
