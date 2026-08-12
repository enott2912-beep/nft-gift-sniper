import { bigint, jsonb, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const listingStatus = pgEnum("listing_status", ["active", "inactive"]);

export const listings = pgTable("listings", {
  slug: text("slug").primaryKey(),
  giftId: text("gift_id").notNull(),
  title: text("title"),
  modelId: text("model_id"),
  modelName: text("model_name"),
  backdropId: text("backdrop_id"),
  backdropName: text("backdrop_name"),
  patternId: text("pattern_id"),
  patternName: text("pattern_name"),
  resalePriceStars: bigint("resale_price_stars", { mode: "number" }).notNull(),
  listedAt: timestamp("listed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  status: listingStatus("status").notNull().default("active"),
  rawPayload: jsonb("raw_payload").notNull(),
});

export type Listing = typeof listings.$inferSelect;
export type NewListing = typeof listings.$inferInsert;
