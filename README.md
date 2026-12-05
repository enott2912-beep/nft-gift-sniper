<h1 align="center">🎁 NFT Gift Sniper</h1>

A TypeScript project for monitoring the official secondary market for collectible Telegram Gifts priced in Stars. It scans resale listings, evaluates them against configurable pricing rules, and records the decisions with the market data that informed them.

**Project paused.** I put the project on hold because of Telegram authorization problems on the server, tighter Telegram security measures, and too few accounts available for testing and operation. The code documents how the collector, strategy, and optional Stars buyer were built.

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.9-blue?style=for-the-badge&logo=typescript" alt="TypeScript 5.9">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22-green?style=for-the-badge&logo=node.js" alt="Node.js 22 or later">
  <img src="https://img.shields.io/badge/GramJS-MTProto-blueviolet?style=for-the-badge" alt="GramJS and MTProto">
  <img src="https://img.shields.io/badge/Telegram-Stars-26A5E4?style=for-the-badge&logo=telegram" alt="Telegram Stars">
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=for-the-badge&logo=postgresql" alt="PostgreSQL 16">
  <img src="https://img.shields.io/badge/Redis-7-DC382D?style=for-the-badge&logo=redis" alt="Redis 7">
  <img src="https://img.shields.io/badge/BullMQ-v5-FF7F00?style=for-the-badge" alt="BullMQ 5">
  <img src="https://img.shields.io/badge/Drizzle_ORM-v0.33-C5F74F?style=for-the-badge&logo=drizzle&logoColor=black" alt="Drizzle ORM 0.33">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose">
  <img src="https://img.shields.io/badge/Prometheus-Metrics-E6522C?style=for-the-badge&logo=prometheus&logoColor=white" alt="Prometheus">
  <img src="https://img.shields.io/badge/Grafana-Dashboards-F46800?style=for-the-badge&logo=grafana&logoColor=white" alt="Grafana">
  <img src="https://img.shields.io/badge/Vitest-v5-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest 5">
  <img src="https://img.shields.io/badge/GitHub_Actions-CI%2FCD-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions">
</p>

## Architecture

```mermaid
flowchart LR
    Market["Telegram Gifts resale market"] <-->|MTProto| Client["Shared GramJS client"]
    Client --> Collector["Paginated listing collector"]
    Collector -->|Normalize and upsert| Postgres["PostgreSQL and Drizzle"]
    Collector -->|Deduplicate| Redis["Redis"]
    Collector --> Strategy["Pricing and rules"]
    Strategy <-->|Rules, price data, decision audit| Postgres
    Strategy -->|Live floor recheck| Client
    Strategy -->|Optional alerts| Bot["Telegram Bot API"]
    Strategy -->|Buyer enabled| Queue["BullMQ purchase queue"]
    Queue --> Buyer["Single purchase worker"]
    Buyer -->|Lock and spend counters| Redis
    Buyer -->|Listing recheck and Stars payment| Client
    Buyer -->|Purchase record| Postgres
```

- **One MTProto client per account.** The unified Node.js process shares a GramJS client between the collector and the optional purchase worker. Marketplace calls use a personal Telegram account. A separate bot token is used for optional notifications with links to the listed gifts.
- **Paginated collection and durable state.** The collector scans the resale catalog by gift type, upserts normalized listings in PostgreSQL, and uses Redis to deduplicate candidates. A successful sweep marks vanished listings inactive. Rows from an incomplete sweep age out of floor calculations through the freshness window.
- **Observable operations.** A watchdog tracks sweep progress. Prometheus collects sweep duration, decision outcomes, stale-floor rejections, queue depth, spend, and service health. Grafana ships with a provisioned datasource and [overview dashboard](monitoring/grafana/dashboards/nft-gift-sniper-overview.json).

## Pricing and purchase safety

The strategy calculates a floor from recent active Stars listings of the same gift type. It excludes the candidate so a discounted listing cannot set its own benchmark. It accounts for the seller's share of a resale when estimating net proceeds. For example, a seller share of `800` per mille means the seller keeps 80% of the resale price.

Rules can target a gift type or apply globally with `gift_id = NULL`. Optional model, backdrop, and pattern filters determine attribute specificity. The strategy evaluates matching rules against price, floor discount, expected profit, and margin. Before recording a live `would_buy` decision, it rechecks the floor listing against Telegram and skips the candidate if the reference lot disappeared or changed price. The decision record includes the floor reference, its last observation, and the time of the recheck.

`BUYER_ENABLED=false` is the default. The collector can record `would_buy` decisions with this setting. The app skips worker startup, the queue rejects purchase requests, and the payment entry point refuses direct calls.

The optional buyer processes one job at a time and uses a Redis lock and spend counters for risk checks. It rechecks the listing, requests a payment form with `inputInvoiceStarGiftResale`, verifies the form total against the queued price, then submits through `payments.sendStarsForm`. The purchase flow is limited to Stars on Telegram's official gift resale market.

## Build and test

Use Node.js 22 or later. The Vitest suite uses test fixtures and mocks for external services. It can run without a Telegram account, PostgreSQL, or Redis.

```bash
npm ci
npm run build
npm test
```

## Run the monitor

On a fresh checkout, `npm ci` creates a local `.env` from [the example](.env.example) and generates PostgreSQL and Redis passwords. Set `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` in that file, replace the Grafana password placeholder with a unique password, and keep `BUYER_ENABLED=false`.

Create a session locally and store the resulting `TELEGRAM_SESSION_STRING` in `.env`. Treat the session string as an account credential and keep it out of Git, logs, and GitHub Secrets.

```bash
npm run auth:login
docker compose up -d --build
docker compose ps
```

Compose starts PostgreSQL and Redis, applies Drizzle migrations, and runs the app and retention service. The retention service removes inactive listings older than 30 days. Add enabled rules to the PostgreSQL `rules` table to evaluate new candidates. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` if you want notifications.

To run the application directly on the host instead of in Compose, start only the storage services, apply migrations, and run the compiled app.

```bash
docker compose up -d postgres redis
npm run db:migrate
npm run build
npm start
```

`npm run worker:collector:prod` is the standalone alternative with its own MTProto client. Run a single app or collector instance per account and keep `BUYER_ENABLED=false` for monitoring.

## Monitoring and deployment

Compose exposes Grafana at `127.0.0.1:3000` and Prometheus at `127.0.0.1:9090` by default. Prometheus scrapes `app:9464` every five seconds over the Docker network. When running the app on the host, `METRICS_PORT` controls its local metrics port. For remote Grafana access, forward its loopback port over SSH.

```bash
ssh -N -L 3000:127.0.0.1:3000 user@server
```

GitHub Actions runs the TypeScript build, Vitest suite, and Docker image build on pushes and pull requests targeting `main`. SSH deployment is available through **Actions → CI/CD Pipeline → Run workflow** on `main`, after validation succeeds. It requires a clean checkout of `main` and a configured `.env` on the server, then fast-forwards to the validated commit.

Configure repository secrets `SSH_HOST`, `SSH_USER`, and either `SSH_KEY` or `SSH_PASSWORD`. `SSH_PORT` defaults to 22. `DEPLOY_PATH` may hold an absolute server path and defaults to `$HOME/nft-gift-sniper`. Telegram credentials stay in the server's `.env`.

## License

[MIT](LICENSE)
