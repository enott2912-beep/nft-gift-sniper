import { bigint, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const purchaseStatus = pgEnum("purchase_status", [
  "would_buy",
  "pending_confirmation",
  "submitted",
  "completed",
  "failed",
  "skipped",
]);

export const purchases = pgTable("purchases", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  giftId: text("gift_id").notNull(),
  priceStars: bigint("price_stars", { mode: "number" }).notNull(),
  status: purchaseStatus("status").notNull(),
  paymentFormId: text("payment_form_id"),
  telegramUpdateId: text("telegram_update_id"),
  errorMessage: text("error_message"),
  rawPayload: jsonb("raw_payload"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Purchase = typeof purchases.$inferSelect;
export type NewPurchase = typeof purchases.$inferInsert;
