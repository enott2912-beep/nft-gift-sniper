<div align="center">

# 🎁 NFT Gift Sniper

**Telegram NFT Gift resale bot — monitors the official Telegram Stars marketplace,
detects below-floor deals and buys profitable lots automatically.**

</div>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.5-blue?style=for-the-badge&logo=typescript" alt="TypeScript">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22-green?style=for-the-badge&logo=node.js" alt="Node.js">
  <img src="https://img.shields.io/badge/GramJS-MTProto-blueviolet?style=for-the-badge" alt="GramJS">
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=for-the-badge&logo=postgresql" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Redis-7-DC382D?style=for-the-badge&logo=redis" alt="Redis">
  <img src="https://img.shields.io/badge/BullMQ-v5-FF7F00?style=for-the-badge" alt="BullMQ">
  <img src="https://img.shields.io/badge/Drizzle_ORM-v0.33-C5F74F?style=for-the-badge&logo=drizzle" alt="Drizzle ORM">
</p>

<p align="center">
  <a href="#overview">Overview</a> •
  <a href="#features">Features</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#getting-started">Getting Started</a> •
  <a href="#strategy">Strategy</a> •
  <a href="#deployment">Deployment</a> •
  <a href="#security">Security</a>
</p>

---

## Overview

**NFT Gift Sniper** is a personal, automated sniper for **Telegram NFT Gifts** sold on the
official Telegram secondary market. It uses a real Telegram user account (via MTProto/GramJS)
to:

- continuously scan resale listings across every active **limited** gift type;
- compare each listing against the current **floor price**, **fair value** and configurable rules;
- record `would_buy` decisions and — when enabled — submit Stars purchases through
  `payments.getPaymentForm` / `payments.sendStarsForm`.

It does **not** buy new limited gifts directly from Telegram and does not use any TON-based
purchase flow. The only marketplace source is the official Telegram Gifts resale market.

## Features

- ⚡ **Live resale sweep** — paginated polling of the official Stars resale market for every limited gift.
- 🏷️ **Floor-aware pricing** — floor computed from `active` listings only, with a recency guard and
  live re-check of the floor lot before any decision.
- 🧠 **Rule engine** — gift-scoped and global rules with `max_price_stars`, `min_discount_percent`,
  `min_expected_profit` and `min_margin_percent` thresholds.
- 🛡️ **Defense-in-depth purchasing gate** — `BUYER_ENABLED=false` is enforced at three independent
  layers (worker boot, enqueue, and purchase call).
- 🔒 **Risk manager** — per-purchase / per-day / per-hour Stars limits enforced against Redis counters
  and a strict single-purchase lock.
- 🔁 **Idempotent ingestion** — Redis-backed listing dedup, Postgres upserts, soft-marking of vanished
  listings in a `finally` block.
- 📈 **Full audit trail** — every `would_buy` and completed purchase stored with raw payload and floor snapshot.
- 🔔 **Telegram notifications** — optional Bot API alerts for profitable deals and purchase events.

## Architecture

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                         Telegram (MTProto)                               │
│  resale market ──► ONE GramJS client (shared) ──► payments/sendStarsForm │
└───────────────┬────────────────────────────────────────┬────────────────┘
                │                                        │
                ▼                                        ▼
        ┌───────────────┐                        ┌────────────────┐
        │  Collector    │                        │ Purchase worker│
        │  sweep loop   │  (same process)        │ risk → recheck │
        │  normalize →  │ ──── enqueue ───────►  │ → payment form │
        │  upsert/dedup │                        │ → sendStarsForm│
        └───────┬───────┘                        └───────┬────────┘
                │                                        │
        ┌───────┴──────┐ ┌───────┐    ┌──────────────┐  ┌──────────┐
        │   Postgres   │ │ Redis │    │   BullMQ     │  │  Redis   │
        │ listings/    │ │ dedup │    │ buyer queue  │  │ risk     │
        │ purchases/   │ └───────┘    └──────────────┘  │ counters │
        │ rules        │                                └──────────┘
        └──────────────┘
```

The collector and the purchase worker share one MTProto client inside a single `app` process
(one instance per account) — no two simultaneous connections with the same session string.

**Source layout:**

```text
src/
├── app.ts                        # Unified entry: single client + collector loop + buyer worker
├── auth/login.ts                 # One-time Telegram session creation
├── config/                       # env.ts (zod-validated), config.ts
├── db/                           # Drizzle schema + SQL migrations
├── redis/                        # client, listing dedup, BullMQ queue
├── marketplaces/telegram-stars/  # MTProto TL bindings, resale scan, client
├── collector/                    # listing-collector.ts (loop) + listing-collector-cli.ts (standalone)
├── strategy/                     # rule matching + price strategy engine
├── pricing/                      # floor price, fair value, sales history
├── risk/                         # risk manager (limits + lock)
├── buyer/                        # stars-buyer.ts + purchase worker
├── notifications/                # Telegram Bot API notifications
└── scripts/                      # test-enqueue.ts, test-notification.ts
```

## Getting Started

### Prerequisites

- Node.js **>= 22**
- PostgreSQL **16**
- Redis **7**
- A Telegram account (the bot operates as your own user via MTProto)

### 1. Environment

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Postgres connection string |
| `REDIS_URL` | ✅ | Redis connection string |
| `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` | ✅ | Your Telegram API credentials |
| `TELEGRAM_SESSION_STRING` | ✅ | MTProto session (see auth below) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | ⬜ | Optional notifications |
| `BUYER_ENABLED` | ⬜ | `false` = read-only monitoring (default, safe) |
| `MAX_STARS_PER_PURCHASE` | ⬜ | Per-purchase Stars cap |
| `MAX_STARS_PER_DAY` | ⬜ | Daily Stars cap |
| `MAX_PURCHASES_PER_HOUR` | ⬜ | Hourly purchase cap (default `10`) |
| `POLL_INTERVAL_MS` | ⬜ | Sweep sleep between cycles (default `10000`) |
| `DEDUP_TTL_SECONDS` | ⬜ | Dedup key TTL (default `3600`) |
| `MAX_FLOOR_AGE_MS` | ⬜ | Floor recency guard (default `7200000`) |
| `SWEEP_WATCHDOG_MAX_SILENCE_MS` | ⬜ | Maximum time without a completed gift sweep (default `1800000`) |
| `RESALE_COMMISSION_PERMILLE` | ⬜ | Seller-share permille, fetched live if unset |

> ⚠️ `BUYER_ENABLED` is parsed with a strict boolean parser — `"false"` is always `false`.
> Never rely on `z.coerce.boolean()` here; it would silently enable purchasing.

### 2. Dependencies & database

```bash
npm ci
docker compose up -d postgres redis     # or point DATABASE_URL/REDIS_URL elsewhere
npm run db:migrate
npm run db:check                        # verify connection & schema
```

### 3. Telegram session (one time)

```bash
npm run auth:login
```

Copy the printed `TELEGRAM_SESSION_STRING=...` value into `.env`. The session string is a
credential — never commit it, never print it again.

### 4. Run

```bash
npm run build                           # production compile
npm run start                           # unified app: collector loop + purchase worker
```

`npm start` runs a single process with one MTProto client; the purchase worker only boots when
`BUYER_ENABLED=true`, otherwise the app stays in read-only monitoring mode. For a standalone
read-only collector (its own client, no buyer): `npm run worker:collector:prod`.

For development:

```bash
npm run dev                             # unified app (watch)
npm run worker:collector                # collector only (watch)
```

### 5. Verify the purchasing gate

```bash
npm run test:enqueue                    # PASS while BUYER_ENABLED=false
```

### 6. Test notifications

```bash
npm run notify:test                     # sends a random active gift with its t.me/nft link
```

## Strategy

A listing is evaluated against the floor price of its gift type, the estimated fair value and every
matching rule. A rule is **global** when its `gift_id` is `NULL` — it applies to every gift type as a
fallback after more specific rules. Decisions are ordered by attribute specificity.

Key pricing semantics:

- The floor is computed from `status='active'` listings only, guarded by `MAX_FLOOR_AGE_MS`, and
  **excludes the candidate itself** so a below-floor listing cannot become its own floor.
- `RESALE_COMMISSION_PERMILLE` is the **seller share** (default `800` → seller keeps 80%,
  Telegram fee 20%). The fee rate used by the strategy is `1 - permille / 1000`.
- A **live floor re-check** runs before recording `would_buy`: if the floor lot is gone or its price
  changed, the decision is skipped as a stale floor.

## Deployment

The repository ships a `Dockerfile` (multi-stage `node:22-alpine`) and a `docker-compose.yml` that runs
Postgres, Redis and three app services: `migrate` (one-shot Drizzle migrations), `app` (the unified
process that runs the collector sweep loop and — when `BUYER_ENABLED=true` — the purchase worker), and
`maintenance` (a daily inactive-listing retention process).

```bash
git clone git@github.com:enott2912-beep/nft-gift-sniper.git
cd nft-gift-sniper
# create .env on the server (never commit it)
docker compose build
docker compose up -d                      # migrate runs first, then the app service
docker compose ps
docker compose logs -f app
# force a migration run anytime:
docker compose run --rm migrate
```

Inside the containers `DATABASE_URL` and `REDIS_URL` are overridden to the compose service names
(`postgres`, `redis`) via the `environment` block — do not rely on the `localhost` values from `.env`.

Operational notes:

- Run **exactly one** `app` instance per Telegram account — it shares a single MTProto client
  (concurrency `1`) to avoid session conflicts.
- Backup Postgres regularly: `docker compose exec postgres pg_dump -U sniper nft_sniper > backup.sql`.
- The purchase worker only boots when `BUYER_ENABLED=true`; otherwise the app is read-only.

### CI/CD with GitHub Actions

Automated CI/CD is configured in `.github/workflows/deploy.yml`:
1. **CI (`validate`)**: Runs on pull requests and pushes to `main`. Installs dependencies with `npm ci`, compiles TypeScript (`npm run build`), and validates the `Dockerfile` build.
2. **CD (`deploy`)**: Runs automatically upon push to `main` (or via manual trigger `Actions -> Run workflow`). Connects to the remote server via SSH, pulls the latest code (`git reset --hard origin/main`), rebuilds images, runs migrations, restarts containers with zero-downtime, and prunes unused images.

#### 1. Configure GitHub Secrets

Go to **Settings -> Secrets and variables -> Actions** in your GitHub repository and add:

| Secret | Required | Description |
|---|---|---|
| `SSH_HOST` | ✅ | Server IP or hostname (e.g. `194.87.x.x`) |
| `SSH_USER` | ✅ | SSH username on the server (e.g. `root` or `ubuntu`) |
| `SSH_PASSWORD` | 🔀 *(either)* | Server SSH user password (if connecting via password) |
| `SSH_KEY` | 🔀 *(either)* | Private SSH key (if connecting via SSH key) |
| `SSH_PORT` | ⬜ | SSH port (defaults to `22` if not set) |
| `DEPLOY_PATH` | ⬜ | Path to project on server (defaults to `$HOME/nft-gift-sniper`) |

> 🔒 **Security:** MTProto session strings and Telegram credentials remain strictly in `.env` on the server and are **never** stored in GitHub Secrets.

#### 2. Server Git Authentication (Deploy Key)

Since this is a private repository, configure a read-only Deploy Key so the server can fetch updates:

```bash
# On the remote server:
ssh-keygen -t ed25519 -C "vps-deploy-key" -f ~/.ssh/github_deploy_key
cat ~/.ssh/github_deploy_key.pub
```

1. Copy the public key into GitHub: **Settings -> Deploy keys -> Add deploy key** (leave "Allow write access" unchecked).
2. Configure SSH on the server (`~/.ssh/config`):
   ```ssh
   Host github.com
     IdentityFile ~/.ssh/github_deploy_key
     StrictHostKeyChecking accept-new
   ```

## Security

- Telegram MTProto credentials and `TELEGRAM_SESSION_STRING` exist only in `.env` (git-ignored).
  The one-time login script is the only place allowed to print a session string.
- Purchases are **disabled by default**. The gate is enforced in three places: the app entry, the
  worker factory, and the enqueue function — a direct call still cannot spend Stars.
- Strictly one purchase worker per account avoids Stars-balance and duplicate-buy races.
- Every purchase path re-checks listing relevance and price immediately before payment
  (`payments.getPaymentForm` → price match → `payments.sendStarsForm`).

## License

Private project — no public license. All rights reserved by the owner.
