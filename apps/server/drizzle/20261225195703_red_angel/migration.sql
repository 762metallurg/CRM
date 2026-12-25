CREATE TYPE "integration_provider" AS ENUM('telegram', 'simulator');--> statement-breakpoint
CREATE TYPE "message_direction" AS ENUM('in', 'out');--> statement-breakpoint
CREATE TYPE "message_kind" AS ENUM('text', 'photo', 'document', 'voice', 'video', 'sticker', 'other');--> statement-breakpoint
CREATE TYPE "message_status" AS ENUM('received', 'pending', 'sending', 'sent', 'failed');--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'message';--> statement-breakpoint
CREATE TABLE "conversation" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"external_chat_id" text NOT NULL,
	"contact_id" uuid,
	"name" text NOT NULL,
	"username" text,
	"preview" text DEFAULT '' NOT NULL,
	"preview_kind" "message_kind" DEFAULT 'text'::"message_kind" NOT NULL,
	"last_direction" "message_direction" DEFAULT 'in'::"message_direction" NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_workspace_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "conversation_chat_key" UNIQUE("account_id","external_chat_id")
);
--> statement-breakpoint
CREATE TABLE "integration_account" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"provider" "integration_provider" NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"sealed_token" text,
	"webhook_secret" text NOT NULL,
	"error" text,
	"poll_offset" bigint DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disconnected_at" timestamp with time zone,
	CONSTRAINT "integration_account_workspace_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "integration_account_external_key" UNIQUE("workspace_id","provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"direction" "message_direction" NOT NULL,
	"kind" "message_kind" DEFAULT 'text'::"message_kind" NOT NULL,
	"body" text NOT NULL,
	"external_id" text,
	"status" "message_status" NOT NULL,
	"error" text,
	"author_id" uuid,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_workspace_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "message_external_key" UNIQUE("conversation_id","external_id")
);
--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "message_id" uuid;--> statement-breakpoint
CREATE INDEX "conversation_recent_idx" ON "conversation" ("workspace_id","last_message_at","id");--> statement-breakpoint
CREATE INDEX "conversation_contact_idx" ON "conversation" ("workspace_id","contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_account_live_key" ON "integration_account" ("provider","external_id") WHERE "disconnected_at" is null;--> statement-breakpoint
CREATE INDEX "message_conversation_idx" ON "message" ("workspace_id","conversation_id","id");--> statement-breakpoint
CREATE INDEX "activity_message_idx" ON "activity" ("workspace_id","message_id");--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_ZwC5tWjw4rG0_fkey" FOREIGN KEY ("workspace_id","account_id") REFERENCES "integration_account"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_bFDx5WB2vCIv_fkey" FOREIGN KEY ("workspace_id","contact_id") REFERENCES "contact"("workspace_id","id");--> statement-breakpoint
ALTER TABLE "integration_account" ADD CONSTRAINT "integration_account_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_duuEV34tCwVt_fkey" FOREIGN KEY ("workspace_id","conversation_id") REFERENCES "conversation"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_workspace_id_message_id_message_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","message_id") REFERENCES "message"("workspace_id","id") ON DELETE CASCADE;