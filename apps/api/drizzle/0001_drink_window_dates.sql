ALTER TABLE "wines" ALTER COLUMN "drink_from" TYPE date USING (CASE WHEN "drink_from" IS NULL THEN NULL ELSE make_date("drink_from", 1, 1) END);
--> statement-breakpoint
ALTER TABLE "wines" ALTER COLUMN "drink_by" TYPE date USING (CASE WHEN "drink_by" IS NULL THEN NULL ELSE make_date("drink_by", 1, 1) END);
