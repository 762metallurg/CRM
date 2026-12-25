ALTER TYPE "activity_type" ADD VALUE 'meeting';--> statement-breakpoint
ALTER TYPE "integration_provider" ADD VALUE 'google';--> statement-breakpoint
CREATE TABLE "calendar_event" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"location" text,
	"url" text,
	"meeting_url" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"attendees" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_event_workspace_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "calendar_event_external_key" UNIQUE("account_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "calendar_event_contact" (
	"workspace_id" uuid NOT NULL,
	"event_id" uuid,
	"contact_id" uuid,
	CONSTRAINT "calendar_event_contact_pkey" PRIMARY KEY("event_id","contact_id")
);
--> statement-breakpoint
CREATE TABLE "google_account" (
	"account_id" uuid PRIMARY KEY,
	"workspace_id" uuid NOT NULL,
	"scopes" text[] NOT NULL,
	"mail_cursor" text,
	"calendar_cursor" text,
	"mail_error" text,
	"calendar_error" text,
	"last_synced_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mail_synced_address" (
	"workspace_id" uuid NOT NULL,
	"account_id" uuid,
	"address" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_synced_address_pkey" PRIMARY KEY("account_id","address")
);
--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "rfc_message_id" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "in_reply_to" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "rfc_references" text[];--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "from_address" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "to_addresses" text[];--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "cc_addresses" text[];--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "calendar_event_id" uuid;--> statement-breakpoint
CREATE INDEX "calendar_event_start_idx" ON "calendar_event" ("workspace_id","starts_at","id");--> statement-breakpoint
CREATE INDEX "calendar_event_contact_idx" ON "calendar_event_contact" ("workspace_id","contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "activity_meeting_key" ON "activity" ("workspace_id","calendar_event_id","contact_id");--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_MCqdZpQfBvn6_fkey" FOREIGN KEY ("workspace_id","account_id") REFERENCES "integration_account"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "calendar_event_contact" ADD CONSTRAINT "calendar_event_contact_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "calendar_event_contact" ADD CONSTRAINT "calendar_event_contact_k7cO7rAe5Fuf_fkey" FOREIGN KEY ("workspace_id","event_id") REFERENCES "calendar_event"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "calendar_event_contact" ADD CONSTRAINT "calendar_event_contact_KIuQfMigCIH4_fkey" FOREIGN KEY ("workspace_id","contact_id") REFERENCES "contact"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "google_account" ADD CONSTRAINT "google_account_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "google_account" ADD CONSTRAINT "google_account_PrEKqWKLgxIe_fkey" FOREIGN KEY ("workspace_id","account_id") REFERENCES "integration_account"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "mail_synced_address" ADD CONSTRAINT "mail_synced_address_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "mail_synced_address" ADD CONSTRAINT "mail_synced_address_tynw4tTbBdxk_fkey" FOREIGN KEY ("workspace_id","account_id") REFERENCES "integration_account"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_byXjI4hbea8L_fkey" FOREIGN KEY ("workspace_id","calendar_event_id") REFERENCES "calendar_event"("workspace_id","id") ON DELETE CASCADE;