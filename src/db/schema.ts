import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { AdapterAccountType } from "next-auth/adapters";

/** student = takes projects · coach = staff lead · admin = curriculum team */
export type Role = "student" | "coach" | "admin";

/*
 * Every timestamp is `timestamptz`. A bare `timestamp` stores wall-clock time
 * with no zone: Postgres writes it in the server's timezone and Drizzle reads
 * it back as UTC, so the value shifts by whatever the server's offset is —
 * an hour out locally, correct on a UTC host, and wrong twice a year on both.
 */
export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: timestamp("emailVerified", { mode: "date", withTimezone: true }),
  image: text("image"),
  /** Null for accounts that sign in with Google only. */
  passwordHash: text("passwordHash"),
  role: text("role").$type<Role>().notNull().default("student"),

  /**
   * Year group — informational only. The handbook is explicit that progression
   * is by demonstrated readiness, not chronological age, so nothing in the app
   * gates on this; it is here so a coach can see who they are talking to.
   */
  grade: text("grade"),

  /**
   * Where the student actually is in the programme. This is the field that
   * carries meaning: a coach moves someone to the next phase when they have
   * shown they are ready, which may not line up with their grade at all.
   */
  phase: text("phase")
    .$type<"exploration" | "execution" | "legacy">()
    .notNull()
    .default("exploration"),

  /** e.g. "2026/27". Lets a cohort be rolled over without deleting history. */
  academicYear: text("academicYear"),

  /** Soft-archive, so a leaver's record survives without them signing in. */
  active: boolean("active").notNull().default(true),

  /** Their own switch, on the profile page. Off means no email, ever. */
  emailAlerts: boolean("emailAlerts").notNull().default(true),

  createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({ columns: [account.provider, account.providerAccountId] }),
  ],
);

/**
 * A student (or coach) signed up to a project. `role` distinguishes the person
 * running the project from the people taking part in it.
 */
export const enrolments = pgTable(
  "enrolment",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Slug from src/data/projects.json — curriculum lives in code, not the DB. */
    projectSlug: text("projectSlug").notNull(),
    role: text("role").$type<"member" | "lead">().notNull().default("member"),
    status: text("status")
      .$type<"active" | "withdrawn">()
      .notNull()
      .default("active"),

    /**
     * The Impact Proposal. "Who benefits, what will be different, and how we
     * will know" is the organising question of the platform — it replaced the
     * strands, which are now an optional tag.
     */
    problem: text("problem").notNull().default(""),
    whoAffected: text("whoAffected").notNull().default(""),
    whatChanges: text("whatChanges").notNull().default(""),
    deliverable: text("deliverable").notNull().default(""),
    skills: text("skills").notNull().default(""),
    needs: text("needs").notNull().default(""),
    risk: text("risk").notNull().default(""),

    /** One indicator, measured against a baseline and a target. */
    indicatorName: text("indicatorName").notNull().default(""),
    indicatorBaseline: text("indicatorBaseline").notNull().default(""),
    indicatorTarget: text("indicatorTarget").notNull().default(""),

    ownTitle: text("ownTitle").notNull().default(""),
    /**
     * The student's own one-line description, given when they start the
     * project. Deliberately not the proposal's `problem` — that is a worked
     * statement a coach approves, this is just "what is it" on day one.
     */
    ownSummary: text("ownSummary").notNull().default(""),
    proposalSubmittedAt: timestamp("proposalSubmittedAt", { mode: "date", withTimezone: true }),

    /**
     * The coach the student is assigned to, chosen when the project starts.
     * Set null rather than cascading if the account goes, because the name
     * below is the part that has to survive — a record of who approved what
     * is no use once the only reference to them is an orphaned id.
     */
    coachId: text("coachId").references(() => users.id, { onDelete: "set null" }),
    coachName: text("coachName").notNull().default(""),

    // --- The approval gate ---
    approvedAt: timestamp("approvedAt", { mode: "date", withTimezone: true }),
    approvedBy: text("approvedBy").references(() => users.id, { onDelete: "set null" }),
    /** Denormalised so the record survives the coach's account being removed. */
    approvedByName: text("approvedByName").notNull().default(""),
    /** A returned proposal comes back with a reason, not a rejection. */
    returnedComment: text("returnedComment").notNull().default(""),
    returnedAt: timestamp("returnedAt", { mode: "date", withTimezone: true }),
    joinedAt: timestamp("joinedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),

    /**
     * Withdrawing is not deleting. The project leaves the student's dashboard
     * but the record — and the reason — stays, for the coach and for the
     * student's own profile.
     */
    withdrawnAt: timestamp("withdrawnAt", { mode: "date", withTimezone: true }),
    withdrawnReason: text("withdrawnReason").notNull().default(""),

    /**
     * The other half of the indicator: the number measured a second time. A
     * project is finished when this exists and the student has said what
     * happened — never because somebody pressed "mark complete".
     */
    indicatorResult: text("indicatorResult").notNull().default(""),
    resultNote: text("resultNote").notNull().default(""),
    /** Optional, and a number rather than prose so it can be added up. */
    peopleReached: integer("peopleReached"),
    finishedAt: timestamp("finishedAt", { mode: "date", withTimezone: true }),

    /**
     * The public showcase. These are minors' projects on an open web page, so
     * it takes two people: the student asks, a coach publishes. Anything the
     * student changes afterwards takes it down until a coach looks again.
     */
    showcaseSummary: text("showcaseSummary").notNull().default(""),
    /** Show the student's first name. Off unless they tick it. */
    showcaseName: boolean("showcaseName").notNull().default(false),
    showcaseRequestedAt: timestamp("showcaseRequestedAt", { mode: "date", withTimezone: true }),
    showcasePublishedAt: timestamp("showcasePublishedAt", { mode: "date", withTimezone: true }),
    showcasePublishedByName: text("showcasePublishedByName").notNull().default(""),
  },
  (t) => [
    uniqueIndex("enrolment_user_project_idx").on(t.userId, t.projectSlug),
    index("enrolment_project_idx").on(t.projectSlug),
  ],
);

/**
 * Everyone else on a project. The enrolment stays the single record of the
 * project and belongs to whoever started it; teammates hang off it. The
 * alternative — one enrolment each — would have meant several copies of one
 * proposal, and a coach approving only one of them.
 */
export const projectMembers = pgTable(
  "projectMember",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    enrolmentId: text("enrolmentId")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addedAt: timestamp("addedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("project_member_idx").on(t.enrolmentId, t.userId),
    index("project_member_user_idx").on(t.userId),
  ],
);

/**
 * Every round between a student and a coach. The enrolment holds only where a
 * proposal stands now; this is how it got there, so a coach's comment is not
 * lost the moment the student acts on it.
 */
export const proposalReviews = pgTable(
  "proposalReview",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    enrolmentId: text("enrolmentId")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"submitted" | "returned" | "approved">().notNull(),
    comment: text("comment").notNull().default(""),
    byName: text("byName").notNull().default(""),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("proposal_review_enrolment_idx").on(t.enrolmentId, t.createdAt)],
);

/**
 * The weekly check-in: what I did, what is next, what is blocking me. One per
 * person per week — writing a second one that week edits the first.
 */
export const checkIns = pgTable(
  "checkIn",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    enrolmentId: text("enrolmentId")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    byName: text("byName").notNull().default(""),
    /** The Monday of the week it covers, "2026-12-14". */
    weekOf: text("weekOf").notNull(),
    did: text("did").notNull(),
    next: text("next").notNull(),
    /** Empty means nothing is blocking them. Anything else flags the coach. */
    blocker: text("blocker").notNull().default(""),
    /** 1–5. Optional: a number someone is forced to give is not a signal. */
    confidence: integer("confidence"),
    /** Answering a blocker is what clears the flag. */
    coachReply: text("coachReply").notNull().default(""),
    repliedByName: text("repliedByName").notNull().default(""),
    repliedAt: timestamp("repliedAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("check_in_week_idx").on(t.enrolmentId, t.userId, t.weekOf),
    index("check_in_enrolment_idx").on(t.enrolmentId, t.weekOf),
  ],
);

/**
 * Proof that something happened: a photo, a file or a link. Files are private
 * — they are photographs of students — so `pathname` is served through
 * /api/files after a permission check and is never a public URL.
 */
export const evidence = pgTable(
  "evidence",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    enrolmentId: text("enrolmentId")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    userId: text("userId").references(() => users.id, { onDelete: "set null" }),
    byName: text("byName").notNull().default(""),
    caption: text("caption").notNull(),
    kind: text("kind").$type<"link" | "file">().notNull(),
    /** The address, for a link. Empty for a file. */
    url: text("url").notNull().default(""),
    /** The file store's key, for a file. Empty for a link. */
    pathname: text("pathname").notNull().default(""),
    fileName: text("fileName").notNull().default(""),
    contentType: text("contentType").notNull().default(""),
    size: integer("size").notNull().default(0),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("evidence_enrolment_idx").on(t.enrolmentId, t.createdAt)],
);

/**
 * Skill badges. What each one is lives in src/lib/badges.ts; this is who has
 * asked for it and who said yes. Claimed with proof, awarded by a coach —
 * nothing here is earned by turning up.
 */
export const badges = pgTable(
  "badge",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    badgeKey: text("badgeKey").notNull(),
    proof: text("proof").notNull(),
    claimedAt: timestamp("claimedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    awardedAt: timestamp("awardedAt", { mode: "date", withTimezone: true }),
    awardedByName: text("awardedByName").notNull().default(""),
    /** Why a coach said not yet. Claiming again clears it. */
    returnedComment: text("returnedComment").notNull().default(""),
  },
  (t) => [uniqueIndex("badge_user_key_idx").on(t.userId, t.badgeKey)],
);

/**
 * AI feedback on a draft. Kept, and shown to the coach as well as the
 * student: what a tool said to a minor should be visible to the adult
 * responsible for them.
 */
export const draftFeedback = pgTable(
  "draftFeedback",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    enrolmentId: text("enrolmentId")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    strength: text("strength").notNull(),
    questions: text("questions").array().notNull(),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("draft_feedback_enrolment_idx").on(t.enrolmentId, t.createdAt),
    index("draft_feedback_user_idx").on(t.userId, t.createdAt),
  ],
);

/**
 * Leaving campus during the day: asked for, approved by staff, then the
 * student signs out and back in. `day` and `backBy` are the school's own
 * calendar day and clock time, so nothing here shifts with a server's zone.
 */
export type PassStatus = "requested" | "approved" | "declined" | "cancelled";

export const campusPasses = pgTable(
  "campusPass",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    reason: text("reason").notNull(),
    /** "15:30" */
    backBy: text("backBy").notNull(),
    status: text("status").$type<PassStatus>().notNull().default("requested"),
    decidedById: text("decidedById").references(() => users.id, { onDelete: "set null" }),
    decidedByName: text("decidedByName").notNull().default(""),
    decisionNote: text("decisionNote").notNull().default(""),
    requestedAt: timestamp("requestedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("leftAt", { mode: "date", withTimezone: true }),
    returnedAt: timestamp("returnedAt", { mode: "date", withTimezone: true }),
  },
  (t) => [
    index("campus_pass_day_idx").on(t.day),
    index("campus_pass_user_idx").on(t.userId),
  ],
);

/**
 * The ideas noticeboard. Somewhere to put a project worth doing that you are
 * not going to run yourself — the catalogue is written by staff, this is what
 * students put up for each other.
 */
export const projectIdeas = pgTable(
  "projectIdea",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    /** Null once the account goes; the name below is what has to survive. */
    suggestedById: text("suggestedById").references(() => users.id, { onDelete: "set null" }),
    suggestedByName: text("suggestedByName").notNull().default(""),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_idea_created_idx").on(t.createdAt)],
);

/**
 * Attendance at the weekly structured work session the handbook fixes as the
 * programme's rhythm. There are no classes or groups in the system — one
 * session, one register, the whole active student roster.
 */
export type AttendanceStatus = "present" | "late" | "excused" | "absent";

export const attendanceSessions = pgTable(
  "attendanceSession",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    /** Calendar day, "2026-10-28". No time of day: a register is for a date. */
    date: text("date").notNull(),
    /** What it was, if the coach wants to say. "Week 4 workshop". */
    title: text("title").notNull().default(""),
    createdByName: text("createdByName").notNull().default(""),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attendance_session_date_idx").on(t.date)],
);

export const attendance = pgTable(
  "attendance",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    sessionId: text("sessionId")
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").$type<AttendanceStatus>().notNull(),
    /** Why — the thing that makes "excused" mean anything to the student. */
    note: text("note").notNull().default(""),
    /**
     * Who marked it. The beta flagged an approval that showed a date and no
     * name; an attendance mark a student may want to dispute needs both.
     */
    markedByName: text("markedByName").notNull().default(""),
    markedAt: timestamp("markedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One mark per student per session — re-marking updates, never duplicates.
    uniqueIndex("attendance_session_user_idx").on(t.sessionId, t.userId),
    index("attendance_user_idx").on(t.userId),
  ],
);

/**
 * Files a coach has put up on the Resources page.
 *
 * The practices in resources.json come from the planning workbook and are
 * regenerated by a script — nobody can add to them from inside the app. This
 * is the other half: a worksheet, a consent form, a slide deck, whatever a
 * coach actually hands out, uploaded and kept beside them.
 *
 * The bytes live in Vercel Blob, not here. `url` is what students follow and
 * `pathname` is the handle the blob store needs to delete it, so removing a
 * row has to take the blob with it or the file outlives every reference to
 * it and nobody can find it again to clean up.
 */
export const coachResources = pgTable(
  "coachResource",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title").notNull(),
    /** What it is for, in the coach's words. Optional — the title often says it. */
    note: text("note").notNull().default(""),
    url: text("url").notNull(),
    /** The blob store's own key, needed to delete. Not shown to anyone. */
    pathname: text("pathname").notNull(),
    /** The name as it left the coach's machine, so the download looks familiar. */
    fileName: text("fileName").notNull().default(""),
    contentType: text("contentType").notNull().default(""),
    size: integer("size").notNull().default(0),
    /** Null once the account goes; the name below is what has to survive. */
    uploadedById: text("uploadedById").references(() => users.id, { onDelete: "set null" }),
    uploadedByName: text("uploadedByName").notNull().default(""),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("coach_resource_created_idx").on(t.createdAt)],
);
