ALTER TABLE "listings" ADD COLUMN "model_rarity_permille" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "backdrop_rarity_permille" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "pattern_rarity_permille" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "would_buy_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rules" ADD COLUMN "min_discount_percent" real;--> statement-breakpoint
ALTER TABLE "rules" ADD COLUMN "min_expected_profit" real;--> statement-breakpoint
ALTER TABLE "rules" ADD COLUMN "min_margin_percent" real;