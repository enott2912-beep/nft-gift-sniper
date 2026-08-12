DO $$ BEGIN
 CREATE TYPE "public"."listing_status" AS ENUM('active', 'inactive');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."purchase_status" AS ENUM('would_buy', 'pending_confirmation', 'submitted', 'completed', 'failed', 'skipped');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "listings" (
	"slug" text PRIMARY KEY NOT NULL,
	"gift_id" text NOT NULL,
	"title" text,
	"model_id" text,
	"model_name" text,
	"backdrop_id" text,
	"backdrop_name" text,
	"pattern_id" text,
	"pattern_name" text,
	"resale_price_stars" bigint NOT NULL,
	"listed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "listing_status" DEFAULT 'active' NOT NULL,
	"raw_payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"gift_id" text NOT NULL,
	"price_stars" bigint NOT NULL,
	"status" "purchase_status" NOT NULL,
	"payment_form_id" text,
	"telegram_update_id" text,
	"error_message" text,
	"raw_payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"gift_id" text NOT NULL,
	"model_name" text,
	"backdrop_name" text,
	"pattern_name" text,
	"max_price_stars" bigint NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
