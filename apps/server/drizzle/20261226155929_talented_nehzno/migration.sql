CREATE TYPE "automation_run_status" AS ENUM('success', 'skipped', 'failed');--> statement-breakpoint
CREATE TABLE "automation_rule" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean NOT NULL,
	"definition" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "automation_rule_workspace_id_key" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "automation_run" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"key" text NOT NULL,
	"status" "automation_run_status" NOT NULL,
	"reason" text,
	"subject" text NOT NULL,
	"deal_id" uuid,
	"conversation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_run_key" UNIQUE("workspace_id","key")
);
--> statement-breakpoint
CREATE INDEX "automation_run_rule_idx" ON "automation_run" ("workspace_id","rule_id","id");--> statement-breakpoint
CREATE INDEX "automation_run_recent_idx" ON "automation_run" ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "automation_rule" ADD CONSTRAINT "automation_rule_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "automation_run" ADD CONSTRAINT "automation_run_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "automation_run" ADD CONSTRAINT "automation_run_gX1LJs1AR4fD_fkey" FOREIGN KEY ("workspace_id","rule_id") REFERENCES "automation_rule"("workspace_id","id") ON DELETE CASCADE;