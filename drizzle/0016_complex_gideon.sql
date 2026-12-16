CREATE TABLE "badge" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"badgeKey" text NOT NULL,
	"proof" text NOT NULL,
	"claimedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"awardedAt" timestamp with time zone,
	"awardedByName" text DEFAULT '' NOT NULL,
	"returnedComment" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campusPass" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"day" text NOT NULL,
	"reason" text NOT NULL,
	"backBy" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"decidedById" text,
	"decidedByName" text DEFAULT '' NOT NULL,
	"decisionNote" text DEFAULT '' NOT NULL,
	"requestedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"leftAt" timestamp with time zone,
	"returnedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "checkIn" (
	"id" text PRIMARY KEY NOT NULL,
	"enrolmentId" text NOT NULL,
	"userId" text NOT NULL,
	"byName" text DEFAULT '' NOT NULL,
	"weekOf" text NOT NULL,
	"did" text NOT NULL,
	"next" text NOT NULL,
	"blocker" text DEFAULT '' NOT NULL,
	"confidence" integer,
	"coachReply" text DEFAULT '' NOT NULL,
	"repliedByName" text DEFAULT '' NOT NULL,
	"repliedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "draftFeedback" (
	"id" text PRIMARY KEY NOT NULL,
	"enrolmentId" text NOT NULL,
	"userId" text NOT NULL,
	"strength" text NOT NULL,
	"questions" text[] NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence" (
	"id" text PRIMARY KEY NOT NULL,
	"enrolmentId" text NOT NULL,
	"userId" text,
	"byName" text DEFAULT '' NOT NULL,
	"caption" text NOT NULL,
	"kind" text NOT NULL,
	"url" text DEFAULT '' NOT NULL,
	"pathname" text DEFAULT '' NOT NULL,
	"fileName" text DEFAULT '' NOT NULL,
	"contentType" text DEFAULT '' NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projectMember" (
	"id" text PRIMARY KEY NOT NULL,
	"enrolmentId" text NOT NULL,
	"userId" text NOT NULL,
	"addedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposalReview" (
	"id" text PRIMARY KEY NOT NULL,
	"enrolmentId" text NOT NULL,
	"kind" text NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"byName" text DEFAULT '' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "indicatorResult" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "resultNote" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "peopleReached" integer;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "finishedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "showcaseSummary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "showcaseName" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "showcaseRequestedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "showcasePublishedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enrolment" ADD COLUMN "showcasePublishedByName" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "emailAlerts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "badge" ADD CONSTRAINT "badge_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campusPass" ADD CONSTRAINT "campusPass_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campusPass" ADD CONSTRAINT "campusPass_decidedById_user_id_fk" FOREIGN KEY ("decidedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkIn" ADD CONSTRAINT "checkIn_enrolmentId_enrolment_id_fk" FOREIGN KEY ("enrolmentId") REFERENCES "public"."enrolment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkIn" ADD CONSTRAINT "checkIn_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draftFeedback" ADD CONSTRAINT "draftFeedback_enrolmentId_enrolment_id_fk" FOREIGN KEY ("enrolmentId") REFERENCES "public"."enrolment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draftFeedback" ADD CONSTRAINT "draftFeedback_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_enrolmentId_enrolment_id_fk" FOREIGN KEY ("enrolmentId") REFERENCES "public"."enrolment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projectMember" ADD CONSTRAINT "projectMember_enrolmentId_enrolment_id_fk" FOREIGN KEY ("enrolmentId") REFERENCES "public"."enrolment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projectMember" ADD CONSTRAINT "projectMember_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposalReview" ADD CONSTRAINT "proposalReview_enrolmentId_enrolment_id_fk" FOREIGN KEY ("enrolmentId") REFERENCES "public"."enrolment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "badge_user_key_idx" ON "badge" USING btree ("userId","badgeKey");--> statement-breakpoint
CREATE INDEX "campus_pass_day_idx" ON "campusPass" USING btree ("day");--> statement-breakpoint
CREATE INDEX "campus_pass_user_idx" ON "campusPass" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "check_in_week_idx" ON "checkIn" USING btree ("enrolmentId","userId","weekOf");--> statement-breakpoint
CREATE INDEX "check_in_enrolment_idx" ON "checkIn" USING btree ("enrolmentId","weekOf");--> statement-breakpoint
CREATE INDEX "draft_feedback_enrolment_idx" ON "draftFeedback" USING btree ("enrolmentId","createdAt");--> statement-breakpoint
CREATE INDEX "draft_feedback_user_idx" ON "draftFeedback" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "evidence_enrolment_idx" ON "evidence" USING btree ("enrolmentId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "project_member_idx" ON "projectMember" USING btree ("enrolmentId","userId");--> statement-breakpoint
CREATE INDEX "project_member_user_idx" ON "projectMember" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "proposal_review_enrolment_idx" ON "proposalReview" USING btree ("enrolmentId","createdAt");--> statement-breakpoint
-- The decisions already on record become the first entries in the history, so
-- a project approved before this existed does not look as if nobody read it.
INSERT INTO "proposalReview" ("id", "enrolmentId", "kind", "comment", "byName", "createdAt")
SELECT gen_random_uuid()::text, "id", 'returned', "returnedComment", '', "returnedAt"
FROM "enrolment" WHERE "returnedAt" IS NOT NULL;
--> statement-breakpoint
INSERT INTO "proposalReview" ("id", "enrolmentId", "kind", "comment", "byName", "createdAt")
SELECT gen_random_uuid()::text, "id", 'approved', '', "approvedByName", "approvedAt"
FROM "enrolment" WHERE "approvedAt" IS NOT NULL;
