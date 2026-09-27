import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, copyFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const envPath = join(process.cwd(), ".env");
const examplePath = join(process.cwd(), ".env.example");

function generatePassword(): string {
  return randomBytes(16).toString("hex");
}

function parseEnv(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    map.set(key, value);
  }
  return map;
}

function isWeak(value: string | undefined): boolean {
  if (!value) return true;
  const weak = ["", "sniper", "password", "change-me-strong", "changeme"];
  if (weak.includes(value)) return true;
  if (value.length < 8) return true;
  return false;
}

function ensure(): void {
  let content = "";
  if (existsSync(envPath)) {
    content = readFileSync(envPath, "utf-8");
  } else if (existsSync(examplePath)) {
    content = readFileSync(examplePath, "utf-8");
    console.log(".env not found, creating from .env.example");
  } else {
    console.log("No .env or .env.example found, skipping ensure-env (likely Docker build)");
    return;
  }

  const map = parseEnv(content);
  let changed = false;

  const ensurePassword = (key: string): string => {
    let value = map.get(key);
    if (isWeak(value)) {
      value = generatePassword();
      map.set(key, value);
      changed = true;
      console.log(`Generated ${key}=*** (32 hex)`);
    }
    return value!;
  };

  const pgPass = ensurePassword("POSTGRES_PASSWORD");
  const redisPass = ensurePassword("REDIS_PASSWORD");

  const expectedDbUrl = `postgres://sniper:${pgPass}@localhost:5432/nft_sniper`;
  const expectedRedisUrl = `redis://:${redisPass}@localhost:6379`;

  const currentDbUrl = map.get("DATABASE_URL");
  if (!currentDbUrl || currentDbUrl.includes("change-me-strong") || currentDbUrl.includes(":sniper@") || !currentDbUrl.includes(pgPass)) {
    map.set("DATABASE_URL", expectedDbUrl);
    changed = true;
    console.log("Updated DATABASE_URL");
  }

  const currentRedisUrl = map.get("REDIS_URL");
  if (!currentRedisUrl || currentRedisUrl.includes("change-me-strong") || currentRedisUrl === "redis://localhost:6379" || !currentRedisUrl.includes(redisPass)) {
    map.set("REDIS_URL", expectedRedisUrl);
    changed = true;
    console.log("Updated REDIS_URL");
  }

  if (!map.has("NODE_ENV")) {
    map.set("NODE_ENV", "development");
    changed = true;
    console.log("Set NODE_ENV=development");
  }

  const defaults: Record<string, string> = {
    BUYER_ENABLED: "false",
    BUYER_QUEUE_NAME: "buyer-purchases",
    MAX_PURCHASES_PER_HOUR: "10",
    POLL_INTERVAL_MS: "10000",
    DEDUP_TTL_SECONDS: "3600",
    MAX_FLOOR_AGE_MS: "7200000",
    SWEEP_WATCHDOG_MAX_SILENCE_MS: "1800000",
    WATCHDOG_FATAL_RESTART_DELAY_MS: "300000",
    RESALE_COMMISSION_PERMILLE: "800",
    METRICS_ENABLED: "true",
    METRICS_PORT: "9464",
    PROMETHEUS_PORT: "9090",
    GRAFANA_PORT: "3000",
    GRAFANA_ADMIN_USER: "admin",
  };

  // GRAFANA_ADMIN_PASSWORD is intentionally NOT auto-generated here:
  // the operator manages it manually (see AGENTS.md Monitoring section).
  // Only a documented placeholder default is applied when the key is missing.
  if (!map.has("GRAFANA_ADMIN_PASSWORD")) {
    map.set("GRAFANA_ADMIN_PASSWORD", "change-me-strong-grafana-password");
    changed = true;
    console.log("Set default GRAFANA_ADMIN_PASSWORD=<placeholder> (change it before public exposure)");
  }

  for (const [k, v] of Object.entries(defaults)) {
    if (!map.has(k)) {
      map.set(k, v);
      changed = true;
      console.log(`Set default ${k}=${v}`);
    }
  }

  if (!changed) {
    console.log(".env already OK, no changes");
    return;
  }

  const lines: string[] = [];
  lines.push("NODE_ENV=" + map.get("NODE_ENV"));
  lines.push("# Database");
  lines.push(`POSTGRES_PASSWORD=${map.get("POSTGRES_PASSWORD")}`);
  lines.push(`DATABASE_URL=${map.get("DATABASE_URL")}`);
  lines.push("");
  lines.push("# Redis");
  lines.push(`REDIS_PASSWORD=${map.get("REDIS_PASSWORD")}`);
  lines.push(`REDIS_URL=${map.get("REDIS_URL")}`);
  lines.push("");

  const passthroughKeys = [
    "TELEGRAM_API_ID",
    "TELEGRAM_API_HASH",
    "TELEGRAM_SESSION_STRING",
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_CHAT_ID",
    "BUYER_ENABLED",
    "BUYER_QUEUE_NAME",
    "MAX_STARS_PER_PURCHASE",
    "MAX_STARS_PER_DAY",
    "MAX_PURCHASES_PER_HOUR",
    "POLL_INTERVAL_MS",
    "DEDUP_TTL_SECONDS",
    "MAX_FLOOR_AGE_MS",
    "SWEEP_WATCHDOG_MAX_SILENCE_MS",
    "WATCHDOG_FATAL_RESTART_DELAY_MS",
    "RESALE_COMMISSION_PERMILLE",
    "METRICS_ENABLED",
    "METRICS_PORT",
    "PROMETHEUS_PORT",
    "GRAFANA_PORT",
    "GRAFANA_ADMIN_USER",
    "GRAFANA_ADMIN_PASSWORD",
  ];

  lines.push("# Telegram MTProto account");
  for (const k of ["TELEGRAM_API_ID", "TELEGRAM_API_HASH", "TELEGRAM_SESSION_STRING"]) {
    if (map.has(k)) lines.push(`${k}=${map.get(k)}`);
  }
  lines.push("");
  lines.push("# Telegram notifications");
  for (const k of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"]) {
    if (map.has(k)) lines.push(`${k}=${map.get(k)}`);
  }
  lines.push("");
  lines.push("# Buyer");
  for (const k of ["BUYER_ENABLED", "BUYER_QUEUE_NAME"]) {
    if (map.has(k)) lines.push(`${k}=${map.get(k)}`);
  }
  lines.push("");
  lines.push("# Risk management");
  if (map.has("MAX_STARS_PER_PURCHASE")) lines.push(`MAX_STARS_PER_PURCHASE=${map.get("MAX_STARS_PER_PURCHASE")}`);
  if (map.has("MAX_STARS_PER_DAY")) lines.push(`MAX_STARS_PER_DAY=${map.get("MAX_STARS_PER_DAY")}`);
  if (map.has("MAX_PURCHASES_PER_HOUR")) lines.push(`MAX_PURCHASES_PER_HOUR=${map.get("MAX_PURCHASES_PER_HOUR")}`);
  lines.push("");
  lines.push("# Collector");
  for (const k of ["POLL_INTERVAL_MS", "DEDUP_TTL_SECONDS", "MAX_FLOOR_AGE_MS", "SWEEP_WATCHDOG_MAX_SILENCE_MS", "WATCHDOG_FATAL_RESTART_DELAY_MS", "RESALE_COMMISSION_PERMILLE"]) {
    if (map.has(k)) lines.push(`${k}=${map.get(k)}`);
  }
  lines.push("");
  lines.push("# Prometheus & Grafana Monitoring");
  for (const k of ["METRICS_ENABLED", "METRICS_PORT", "PROMETHEUS_PORT", "GRAFANA_PORT", "GRAFANA_ADMIN_USER", "GRAFANA_ADMIN_PASSWORD"]) {
    if (map.has(k)) lines.push(`${k}=${map.get(k)}`);
  }

  const newContent = lines.join("\n") + "\n";

  if (existsSync(envPath) && !existsSync(envPath + ".bak")) {
    try {
      copyFileSync(envPath, envPath + ".bak");
      console.log("Backup created at .env.bak");
    } catch {}
  }

  const tmpPath = envPath + ".tmp";
  writeFileSync(tmpPath, newContent, "utf-8");
  writeFileSync(envPath, newContent, "utf-8");
  try {
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
  } catch {}

  console.log(".env updated successfully");
}

ensure();
