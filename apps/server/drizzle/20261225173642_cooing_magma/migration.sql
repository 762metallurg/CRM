CREATE TYPE "currency" AS ENUM('UAH', 'USD', 'EUR');--> statement-breakpoint
CREATE TYPE "deal_status" AS ENUM('open', 'won', 'lost');--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'deal_created';--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'stage_changed';--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'deal_won';--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'deal_lost';--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'deal_reopened';--> statement-breakpoint
ALTER TYPE "activity_type" ADD VALUE 'task_done';--> statement-breakpoint
CREATE TABLE "deal" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"title" text NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"currency" "currency" DEFAULT 'UAH'::"currency" NOT NULL,
	"status" "deal_status" DEFAULT 'open'::"deal_status" NOT NULL,
	"company_id" uuid,
	"owner_id" uuid,
	"expected_close_on" date,
	"closed_at" timestamp with time zone,
	"lost_reason" text,
	"search_text" text NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "deal_workspace_id_key" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "deal_contact" (
	"workspace_id" uuid NOT NULL,
	"deal_id" uuid,
	"contact_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deal_contact_pkey" PRIMARY KEY("deal_id","contact_id")
);
--> statement-breakpoint
CREATE TABLE "deal_stage_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"status" "deal_status" NOT NULL,
	"changed_by_id" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pipeline" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "pipeline_workspace_id_key" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "stage" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"probability" integer NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "stage_pipeline_key" UNIQUE("workspace_id","pipeline_id","id")
);
--> statement-breakpoint
CREATE TABLE "task" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"workspace_id" uuid NOT NULL,
	"title" text NOT NULL,
	"due_on" date,
	"due_at" timestamp with time zone,
	"assignee_id" uuid,
	"contact_id" uuid,
	"company_id" uuid,
	"deal_id" uuid,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "task_workspace_id_key" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "deal_id" uuid;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "task_id" uuid;--> statement-breakpoint
CREATE INDEX "deal_board_idx" ON "deal" ("workspace_id","pipeline_id","status","stage_id");--> statement-breakpoint
CREATE INDEX "deal_title_idx" ON "deal" ("workspace_id","title" collate "uk-x-icu","id");--> statement-breakpoint
CREATE INDEX "deal_company_idx" ON "deal" ("workspace_id","company_id");--> statement-breakpoint
CREATE INDEX "deal_search_idx" ON "deal" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "deal_contact_contact_idx" ON "deal_contact" ("workspace_id","contact_id");--> statement-breakpoint
CREATE INDEX "deal_stage_history_deal_idx" ON "deal_stage_history" ("workspace_id","deal_id","id");--> statement-breakpoint
CREATE INDEX "task_due_idx" ON "task" ("workspace_id","due_on","due_at","id");--> statement-breakpoint
CREATE INDEX "task_deal_idx" ON "task" ("workspace_id","deal_id");--> statement-breakpoint
CREATE INDEX "task_contact_idx" ON "task" ("workspace_id","contact_id");--> statement-breakpoint
CREATE INDEX "task_company_idx" ON "task" ("workspace_id","company_id");--> statement-breakpoint
CREATE INDEX "activity_deal_idx" ON "activity" ("workspace_id","deal_id","id");--> statement-breakpoint
CREATE INDEX "activity_task_idx" ON "activity" ("workspace_id","task_id");--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_APQfrApt78YY_fkey" FOREIGN KEY ("workspace_id","pipeline_id","stage_id") REFERENCES "stage"("workspace_id","pipeline_id","id");--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_company_id_company_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","company_id") REFERENCES "company"("workspace_id","id");--> statement-breakpoint
ALTER TABLE "deal_contact" ADD CONSTRAINT "deal_contact_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deal_contact" ADD CONSTRAINT "deal_contact_workspace_id_deal_id_deal_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","deal_id") REFERENCES "deal"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deal_contact" ADD CONSTRAINT "deal_contact_cHmQ7x48RcRL_fkey" FOREIGN KEY ("workspace_id","contact_id") REFERENCES "contact"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deal_stage_history" ADD CONSTRAINT "deal_stage_history_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deal_stage_history" ADD CONSTRAINT "deal_stage_history_changed_by_id_user_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "deal_stage_history" ADD CONSTRAINT "deal_stage_history_MT7MWHGcLcHY_fkey" FOREIGN KEY ("workspace_id","deal_id") REFERENCES "deal"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deal_stage_history" ADD CONSTRAINT "deal_stage_history_8WWAY9m8alZu_fkey" FOREIGN KEY ("workspace_id","pipeline_id","stage_id") REFERENCES "stage"("workspace_id","pipeline_id","id");--> statement-breakpoint
ALTER TABLE "pipeline" ADD CONSTRAINT "pipeline_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "stage" ADD CONSTRAINT "stage_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "stage" ADD CONSTRAINT "stage_workspace_id_pipeline_id_pipeline_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","pipeline_id") REFERENCES "pipeline"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_assignee_id_user_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_contact_id_contact_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","contact_id") REFERENCES "contact"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_company_id_company_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","company_id") REFERENCES "company"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_deal_id_deal_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","deal_id") REFERENCES "deal"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_workspace_id_deal_id_deal_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","deal_id") REFERENCES "deal"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_workspace_id_task_id_task_workspace_id_id_fkey" FOREIGN KEY ("workspace_id","task_id") REFERENCES "task"("workspace_id","id") ON DELETE CASCADE;