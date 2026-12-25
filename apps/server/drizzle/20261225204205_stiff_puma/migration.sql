ALTER TABLE "message" ADD COLUMN "client_key" uuid;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_client_key" UNIQUE("workspace_id","conversation_id","client_key");