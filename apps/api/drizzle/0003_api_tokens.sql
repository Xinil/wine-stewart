ALTER TABLE "inventories" ADD COLUMN "api_token_hash" text;
ALTER TABLE "inventories" ADD COLUMN "api_token_created_at" timestamp with time zone;
ALTER TABLE "inventories" ADD COLUMN "api_token_last_used_at" timestamp with time zone;
