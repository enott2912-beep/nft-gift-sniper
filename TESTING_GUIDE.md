# Testing Guide — Floor Price Race Condition Fix

## Changes Implemented

### 1. Configuration Updates (src/config/env.ts)
- `MAX_FLOOR_AGE_MS`: 1h → 2h (7200000ms)
- `DEDUP_TTL_SECONDS`: 1h → 2h (7200s)  
- `SWEEP_WATCHDOG_MAX_SILENCE_MS`: 15min → 30min (1800000ms)
- **NEW**: `MIN_FLOOR_SAMPLE_SIZE`: default 3

### 2. Floor Price Validation (src/pricing/floor-price.ts)
- Rejects floor when `activeCount < MIN_FLOOR_SAMPLE_SIZE`
- Logs: `"Floor rejected: insufficient sample size"`

### 3. Batched Evaluation (src/collector/listing-collector.ts)
- Listings evaluated AFTER pagination completes, not during
- Logs: `"Evaluating new listings after pagination"` with count
- Protects against incomplete pagination marking with `paginationCompleted` flag
- Logs: `"Pagination incomplete, skipping inactive marking to avoid phantoms"`

### 4. Purchase-Time Floor Re-verification (src/buyer/stars-buyer.ts)
- DB floor recalculated before `sendStarsForm`
- Rejects if `candidatePrice >= liveFloor`
- Fetches fresh commission rate via MTProto

## Testing Steps

### Phase 1: Build and Deploy (BUYER_ENABLED=false)

```bash
# 1. Rebuild app container
docker-compose build app

# 2. Stop existing app (if running)
docker-compose stop app

# 3. Start with read-only mode
docker-compose up -d app

# 4. Verify environment
docker exec nft-gift-sniper-app-1 env | grep -E "BUYER_ENABLED|MAX_FLOOR_AGE_MS|MIN_FLOOR_SAMPLE_SIZE"
```

Expected output:
```
BUYER_ENABLED=false
MAX_FLOOR_AGE_MS=7200000
MIN_FLOOR_SAMPLE_SIZE=3
```

### Phase 2: Monitor Logs (24-48h)

```bash
# Real-time monitoring
docker logs -f nft-gift-sniper-app-1 | grep -E "insufficient sample size|Evaluating new listings|Pagination incomplete|WOULD BUY"

# Or save to file for analysis
docker logs -f nft-gift-sniper-app-1 > /tmp/sniper-test.log
```

### Phase 3: Validation Queries

```bash
# Check floorActiveCount distribution in would_buy decisions
docker exec nft-gift-sniper-postgres-1 psql -U sniper -d nft_sniper -c \
  "SELECT 
     raw_payload->>'floorActiveCount' as floor_count,
     count(*) as decisions,
     round(avg((raw_payload->>'floorActiveCount')::int)) as avg_count
   FROM purchases 
   WHERE status='would_buy' 
     AND created_at > NOW() - INTERVAL '24 hours'
   GROUP BY 1 
   ORDER BY 1::int;"

# Check "insufficient sample" rejection rate
grep "insufficient sample size" /tmp/sniper-test.log | wc -l
grep "WOULD BUY" /tmp/sniper-test.log | wc -l
# Rejection rate should be < 5%

# Check batched evaluation is working
grep "Evaluating new listings after pagination" /tmp/sniper-test.log | head -20

# Check no phantom inactive marking
grep "Pagination incomplete" /tmp/sniper-test.log
# Should be empty during normal operation
```

### Phase 4: Enable Purchases (After 24-48h validation)

```bash
# 1. Update .env
echo "BUYER_ENABLED=true" >> .env

# 2. Restart app
docker-compose restart app

# 3. Monitor first 5 purchases closely
docker logs -f nft-gift-sniper-app-1 | grep -E "Purchase enqueued|Purchase completed|RiskRejection"
```

### Phase 5: Post-Purchase Validation

```bash
# Check completed purchases have proper floor audit data
docker exec nft-gift-sniper-postgres-1 psql -U sniper -d nft_sniper -c \
  "SELECT 
     slug,
     price_stars,
     raw_payload->>'floorCheckedAt' as floor_checked,
     raw_payload->>'floorActiveCount' as floor_count,
     raw_payload->>'floorListingSlug' as floor_slug
   FROM purchases 
   WHERE status='completed' 
     AND created_at > NOW() - INTERVAL '1 hour'
   ORDER BY created_at DESC 
   LIMIT 10;"
```

## Success Criteria

✅ **Floor validation working**:
- All `would_buy` decisions have `floorActiveCount >= 3`
- "insufficient sample size" logs < 5% of total decisions

✅ **Batched evaluation working**:
- "Evaluating new listings after pagination" appears after each giftId sweep
- No immediate evaluation during pagination loop

✅ **Pagination protection working**:
- No "Pagination incomplete" warnings during normal operation
- If SIGTERM/errors occur, warning is logged and inactive marking skipped

✅ **Purchase-time re-verification working**:
- No purchases with `candidatePrice >= floor` slip through
- Purchase logs show floor was recalculated before `sendStarsForm`

## Rollback Plan

If rejection rate > 50%:
```bash
# Lower threshold temporarily
docker exec nft-gift-sniper-app-1 sh -c 'echo "MIN_FLOOR_SAMPLE_SIZE=2" >> /app/.env'
docker-compose restart app
```

If latency regression > 10s per purchase:
```bash
# Revert to old code
git checkout HEAD~1 src/
docker-compose build app
docker-compose restart app
```

## Expected Behavior Changes

### Before Fix
- Floor calculated from 1 listing during pagination = stale/incomplete data
- Listings evaluated immediately = race condition with pagination
- SIGTERM during sweep = phantom inactive listings

### After Fix
- Floor requires ≥3 active listings = more reliable minimum
- Listings evaluated after pagination completes = complete data view
- SIGTERM during sweep = inactive marking skipped with warning

## Observability

Key metrics to add (manual implementation):
- Alert: `floorActiveCount < 5` in would_buy (approaching threshold)
- Metric: p50/p95/p99 of `floorActiveCount` per giftId
- Metric: time delta between `lastSeenAt` and decision timestamp
- Alert: floor age > 1.5h (approaching 2h MAX_FLOOR_AGE_MS)
