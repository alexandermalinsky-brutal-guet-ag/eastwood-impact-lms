CREATE TABLE "coachResource" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"url" text NOT NULL,
	"pathname" text NOT NULL,
	"fileName" text DEFAULT '' NOT NULL,
	"contentType" text DEFAULT '' NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"uploadedById" text,
	"uploadedByName" text DEFAULT '' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coachResource" ADD CONSTRAINT "coachResource_uploadedById_user_id_fk" FOREIGN KEY ("uploadedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coach_resource_created_idx" ON "coachResource" USING btree ("createdAt");