CREATE TABLE "reminder_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_type" varchar(20) NOT NULL,
	"source_id" varchar(255) NOT NULL,
	"occurrence_id" varchar(255) NOT NULL,
	"scheduled_start" timestamp with time zone NOT NULL,
	"offset_minutes" integer NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"claimed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"skipped_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_reminder_source_type" CHECK ("reminder_records"."source_type" IN ('regular_service', 'special_event')),
	CONSTRAINT "chk_reminder_status" CHECK ("reminder_records"."status" IN ('pending', 'processing', 'sent', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"device_label" varchar(100),
	"last_successful_delivery_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint"),
	CONSTRAINT "chk_push_subscription_status" CHECK ("push_subscriptions"."status" IN ('active', 'disabled', 'invalid'))
);
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_reminder_identity" ON "reminder_records" USING btree ("source_type","source_id","occurrence_id","offset_minutes");--> statement-breakpoint
CREATE INDEX "idx_reminder_due_status" ON "reminder_records" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "idx_reminder_source_occurrence" ON "reminder_records" USING btree ("source_type","source_id","occurrence_id");--> statement-breakpoint
CREATE INDEX "idx_push_subscriptions_user_status" ON "push_subscriptions" USING btree ("user_id","status");--> statement-breakpoint