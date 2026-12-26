ALTER TABLE "contact" ADD COLUMN "deleted_by_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contact_channel" ADD COLUMN "vouched" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Everything there is so far was put in, and deleted, by owners.
UPDATE "contact_channel" SET "vouched" = true;--> statement-breakpoint
UPDATE "contact" SET "deleted_by_owner" = true WHERE "deleted_at" IS NOT NULL;
