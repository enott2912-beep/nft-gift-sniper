CREATE INDEX IF NOT EXISTS "listings_active_gift_last_seen_price_idx"
  ON "listings" ("gift_id", "last_seen_at", "resale_price_stars")
  WHERE "status" = 'active';
