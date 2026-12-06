-- AI assistant: per-user provider settings, conversations, wire messages, tool actions.
-- Additive only. Generated from src/db/schema.ts with drizzle-kit generate.
BEGIN;

CREATE TABLE "assistant_actions" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"message_seq" integer NOT NULL,
	"call_index" integer NOT NULL,
	"tool_call_id" text NOT NULL,
	"name" text NOT NULL,
	"effect" text NOT NULL,
	"arguments" text NOT NULL,
	"summary" text NOT NULL,
	"status" text NOT NULL,
	"result" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_actions_valid_effect" CHECK ("assistant_actions"."effect" in ('read', 'write')),
	CONSTRAINT "assistant_actions_valid_status" CHECK ("assistant_actions"."status" in ('pending', 'applying', 'applied', 'rejected', 'failed', 'expired'))
);

CREATE TABLE "assistant_conversations" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"user_id" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"window_start_seq" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_conversations_id_user_id_unique" UNIQUE("id","user_id")
);

CREATE TABLE "assistant_messages" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"seq" integer NOT NULL,
	"role" text NOT NULL,
	"wire" text NOT NULL,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"cached_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_messages_valid_role" CHECK ("assistant_messages"."role" in ('user', 'assistant', 'tool'))
);

CREATE TABLE "assistant_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"base_url" text NOT NULL,
	"model" text NOT NULL,
	"api_key_ciphertext" text,
	"api_key_hint" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "assistant_actions" ADD CONSTRAINT "assistant_actions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "assistant_actions" ADD CONSTRAINT "assistant_actions_conversation_owner_fk" FOREIGN KEY ("conversation_id","user_id") REFERENCES "public"."assistant_conversations"("id","user_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "assistant_conversations" ADD CONSTRAINT "assistant_conversations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_conversation_owner_fk" FOREIGN KEY ("conversation_id","user_id") REFERENCES "public"."assistant_conversations"("id","user_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "assistant_settings" ADD CONSTRAINT "assistant_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX "assistant_actions_message_call_uidx" ON "assistant_actions" USING btree ("conversation_id","message_seq","call_index");
CREATE INDEX "assistant_actions_conversation_status_idx" ON "assistant_actions" USING btree ("conversation_id","status");
CREATE INDEX "assistant_conversations_user_updated_idx" ON "assistant_conversations" USING btree ("user_id","updated_at");
CREATE UNIQUE INDEX "assistant_messages_conversation_seq_uidx" ON "assistant_messages" USING btree ("conversation_id","seq");
CREATE INDEX "assistant_messages_user_idx" ON "assistant_messages" USING btree ("user_id");

COMMIT;
