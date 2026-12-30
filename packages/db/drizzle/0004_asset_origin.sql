CREATE TYPE "public"."asset_origin" AS ENUM('TEAM', 'SEED');--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "origin" "asset_origin" DEFAULT 'TEAM' NOT NULL;--> statement-breakpoint
CREATE INDEX "assets_origin_idx" ON "assets" USING btree ("origin","status","created_at" DESC NULLS LAST);