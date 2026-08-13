import { bigint, boolean, pgTable, real, serial, text, timestamp } from "drizzle-orm/pg-core";

export const rules = pgTable("rules", {
  id: serial("id").primaryKey(),
  giftId: text("gift_id").notNull(),
  modelName: text("model_name"),
  backdropName: text("backdrop_name"),
  patternName: text("pattern_name"),
  maxPriceStars: bigint("max_price_stars", { mode: "number" }).notNull(),
  minDiscountPercent: real("min_discount_percent"),
  minExpectedProfit: real("min_expected_profit"),
  minMarginPercent: real("min_margin_percent"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Rule = typeof rules.$inferSelect;
export type NewRule = typeof rules.$inferInsert;
