import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import { db, isDatabaseConfigured } from "@/db";
import {
  attendance,
  attendanceSessions,
  badges,
  campusPasses,
  checkIns,
  coachResources,
  draftFeedback,
  enrolments,
  evidence,
  projectIdeas,
  projectMembers,
  proposalReviews,
  users,
  type AttendanceStatus,
} from "@/db/schema";
import { schoolDay, weekOf } from "@/lib/dates";
import { projectSignal } from "@/lib/progress";

export type EnrolmentRow = typeof enrolments.$inferSelect;

/**
 * Every query here is wrapped so the app degrades to an empty state — with a
 * visible warning — rather than crashing when Postgres is not yet attached.
 */
async function safe<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  if (!isDatabaseConfigured()) return fallback;
  try {
    return await run();
  } catch (error) {
    console.error("[db]", error);
    return fallback;
  }
}

/** Projects somebody is on, whether they started them or were added. */
const onProject = (userId: string) =>
  or(
    eq(enrolments.userId, userId),
    inArray(
      enrolments.id,
      db()
        .select({ id: projectMembers.enrolmentId })
        .from(projectMembers)
        .where(eq(projectMembers.userId, userId)),
    ),
  );

export async function myEnrolments(userId: string) {
  return safe(
    () =>
      db().select().from(enrolments).where(onProject(userId)).orderBy(desc(enrolments.joinedAt)),
    [] as EnrolmentRow[],
  );
}

export async function myEnrolmentFor(userId: string, projectSlug: string) {
  return safe(async () => {
    const [row] = await db()
      .select()
      .from(enrolments)
      .where(and(onProject(userId), eq(enrolments.projectSlug, projectSlug)))
      .limit(1);
    return row ?? null;
  }, null as EnrolmentRow | null);
}

/** Which of these projects this person has already checked in on this week. */
export async function checkedInThisWeek(userId: string) {
  return safe(async () => {
    const rows = await db()
      .select({ enrolmentId: checkIns.enrolmentId })
      .from(checkIns)
      .where(and(eq(checkIns.userId, userId), eq(checkIns.weekOf, weekOf())));
    return rows.map((r) => r.enrolmentId);
  }, [] as string[]);
}

export type TeamMember = { userId: string; name: string | null; email: string; owner: boolean };

async function teamsFor(rows: { id: string; userId: string }[]) {
  const teams = new Map<string, TeamMember[]>();
  if (rows.length === 0) return teams;
  const ids = rows.map((r) => r.id);
  const [owners, members] = await Promise.all([
    db()
      .select({ enrolmentId: enrolments.id, userId: users.id, name: users.name, email: users.email })
      .from(enrolments)
      .innerJoin(users, eq(enrolments.userId, users.id))
      .where(inArray(enrolments.id, ids)),
    db()
      .select({
        enrolmentId: projectMembers.enrolmentId, userId: users.id, name: users.name, email: users.email,
      })
      .from(projectMembers)
      .innerJoin(users, eq(projectMembers.userId, users.id))
      .where(inArray(projectMembers.enrolmentId, ids))
      .orderBy(asc(projectMembers.addedAt)),
  ]);
  for (const [list, owner] of [[owners, true], [members, false]] as const) {
    for (const { enrolmentId, ...person } of list) {
      teams.set(enrolmentId, [...(teams.get(enrolmentId) ?? []), { ...person, owner }]);
    }
  }
  return teams;
}

/** Everything on a project's page besides the proposal itself. */
export async function projectDetail(enrolment: EnrolmentRow) {
  const here = enrolment.id;
  return safe(async () => {
    const [teams, history, weeks, proof, feedback] = await Promise.all([
      teamsFor([enrolment]),
      db().select().from(proposalReviews).where(eq(proposalReviews.enrolmentId, here))
        .orderBy(desc(proposalReviews.createdAt)),
      db().select().from(checkIns).where(eq(checkIns.enrolmentId, here))
        .orderBy(desc(checkIns.weekOf), desc(checkIns.createdAt)),
      db().select().from(evidence).where(eq(evidence.enrolmentId, here))
        .orderBy(desc(evidence.createdAt)),
      db().select().from(draftFeedback).where(eq(draftFeedback.enrolmentId, here))
        .orderBy(desc(draftFeedback.createdAt)).limit(3),
    ]);
    return { team: teams.get(here) ?? [], history, checkIns: weeks, evidence: proof, feedback };
  }, {
    team: [] as TeamMember[],
    history: [] as (typeof proposalReviews.$inferSelect)[],
    checkIns: [] as (typeof checkIns.$inferSelect)[],
    evidence: [] as (typeof evidence.$inferSelect)[],
    feedback: [] as (typeof draftFeedback.$inferSelect)[],
  });
}

/** Staff overview: everyone on the platform and how much they are carrying. */
export async function staffOverview() {
  return safe(
    () =>
      db()
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          grade: users.grade,
          phase: users.phase,
          enabled: users.active,
          // Their own projects, plus the ones they were added to.
          active: sql<number>`cast(count(*) filter (where ${enrolments.status} = 'active') + (
            select count(*) from "projectMember" m join "enrolment" e on e."id" = m."enrolmentId"
            where m."userId" = "user"."id" and e."status" = 'active'
          ) as int)`,
          withdrawn: sql<number>`cast(count(*) filter (where ${enrolments.status} = 'withdrawn') as int)`,
        })
        .from(users)
        .leftJoin(enrolments, eq(users.id, enrolments.userId))
        .groupBy(users.id, users.name, users.email, users.role, users.grade, users.phase, users.active)
        .orderBy(asc(users.name)),
    [] as {
      id: string;
      name: string | null;
      email: string;
      role: "student" | "coach" | "admin";
      grade: string | null;
      phase: "exploration" | "execution" | "legacy";
      enabled: boolean;
      active: number;
      withdrawn: number;
    }[],
  );
}


/** The signed-in person's own profile fields. */
export async function myProfile(userId: string) {
  return safe(async () => {
    const [row] = await db()
      .select({
        name: users.name,
        email: users.email,
        role: users.role,
        grade: users.grade,
        phase: users.phase,
        academicYear: users.academicYear,
        emailAlerts: users.emailAlerts,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row ?? null;
  }, null as {
    name: string | null;
    email: string;
    role: "student" | "coach" | "admin";
    grade: string | null;
    phase: "exploration" | "execution" | "legacy";
    academicYear: string | null;
    emailAlerts: boolean;
    createdAt: Date;
  } | null);
}


/**
 * The coaches a student can be assigned to. Archived accounts are left out —
 * assigning someone to a coach who cannot sign in is assigning them to nobody.
 */
export async function coachList() {
  return safe(() =>
    db()
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(and(eq(users.role, "coach"), eq(users.active, true)))
      .orderBy(asc(users.name)),
    [] as { id: string; name: string | null; email: string }[],
  );
}

/** The ideas noticeboard, newest first. */
export async function projectIdeaList() {
  return safe(() =>
    db()
      .select()
      .from(projectIdeas)
      .orderBy(desc(projectIdeas.createdAt)),
    [] as (typeof projectIdeas.$inferSelect)[],
  );
}

/** Files coaches have put on the Resources page, newest first. */
export async function coachResourceList() {
  return safe(() =>
    db()
      .select()
      .from(coachResources)
      .orderBy(desc(coachResources.createdAt)),
    [] as (typeof coachResources.$inferSelect)[],
  );
}

/** Proposals sitting in the approval queue. */
export async function proposalsAwaitingReview() {
  return safe(() =>
    db()
      .select({
        enrolmentId: enrolments.id, projectSlug: enrolments.projectSlug,
        ownTitle: enrolments.ownTitle, problem: enrolments.problem,
        submittedAt: enrolments.proposalSubmittedAt,
        coachId: enrolments.coachId, coachName: enrolments.coachName,
        studentName: users.name,
      })
      .from(enrolments)
      .innerJoin(users, eq(enrolments.userId, users.id))
      .where(and(
        eq(enrolments.status, "active"),
        sql`${enrolments.proposalSubmittedAt} is not null`,
        sql`${enrolments.approvedAt} is null`,
      ))
      .orderBy(asc(enrolments.proposalSubmittedAt)),
    [] as {
      enrolmentId: string; projectSlug: string; ownTitle: string; problem: string;
      submittedAt: Date | null; coachId: string | null; coachName: string;
      studentName: string | null;
    }[],
  );
}

/**
 * The coach's overview: every active student, and every project with the
 * signal that says whether somebody should step in. Read in a handful of
 * queries and joined here, because "latest check-in per person per project"
 * is three lines of code and a page of SQL.
 */
export async function coachOverview() {
  return safe(async () => {
    const [students, projects, weeks] = await Promise.all([
      db()
        .select({
          id: users.id, name: users.name, email: users.email, grade: users.grade, phase: users.phase,
        })
        .from(users)
        .where(and(eq(users.role, "student"), eq(users.active, true)))
        .orderBy(asc(users.name)),
      db()
        .select({
          id: enrolments.id, userId: enrolments.userId, projectSlug: enrolments.projectSlug,
          ownTitle: enrolments.ownTitle, status: enrolments.status, problem: enrolments.problem,
          proposalSubmittedAt: enrolments.proposalSubmittedAt, approvedAt: enrolments.approvedAt,
          returnedAt: enrolments.returnedAt, finishedAt: enrolments.finishedAt,
          withdrawnReason: enrolments.withdrawnReason,
          coachId: enrolments.coachId, coachName: enrolments.coachName, joinedAt: enrolments.joinedAt,
        })
        .from(enrolments)
        .innerJoin(users, eq(enrolments.userId, users.id))
        .where(eq(users.role, "student"))
        .orderBy(desc(enrolments.joinedAt)),
      db()
        .select({
          id: checkIns.id, enrolmentId: checkIns.enrolmentId, userId: checkIns.userId,
          byName: checkIns.byName, blocker: checkIns.blocker, coachReply: checkIns.coachReply,
          createdAt: checkIns.createdAt,
        })
        .from(checkIns)
        .orderBy(desc(checkIns.weekOf)),
    ]);

    const teams = await teamsFor(projects);
    return {
      students,
      projects: projects.map((p) => {
        // Newest first, so the first one seen for each person is their latest.
        // Only that one counts: a blocker they have since moved past is over.
        const latest = new Map<string, (typeof weeks)[number]>();
        for (const w of weeks) {
          if (w.enrolmentId === p.id && !latest.has(w.userId)) latest.set(w.userId, w);
        }
        const last = [...latest.values()];
        const open = last.find((w) => w.blocker && !w.coachReply);
        const times = last.map((w) => w.createdAt.getTime());
        const lastCheckInAt = times.length ? new Date(Math.max(...times)) : null;
        return {
          ...p,
          team: teams.get(p.id) ?? [],
          lastCheckInAt,
          blocker: open ? { checkInId: open.id, byName: open.byName, text: open.blocker } : null,
          signal: projectSignal({ ...p, lastCheckInAt, openBlocker: open?.blocker ?? "" }),
        };
      }),
    };
  }, { students: [], projects: [] });
}

export type CoachOverview = Awaited<ReturnType<typeof coachOverview>>;

/** Finished projects whose student has asked to be on the public page. */
export async function showcaseRequests() {
  return safe(() =>
    db()
      .select({
        enrolmentId: enrolments.id, projectSlug: enrolments.projectSlug, title: enrolments.ownTitle,
        summary: enrolments.showcaseSummary, showName: enrolments.showcaseName,
        requestedAt: enrolments.showcaseRequestedAt, studentName: users.name,
        indicatorName: enrolments.indicatorName, baseline: enrolments.indicatorBaseline,
        result: enrolments.indicatorResult,
      })
      .from(enrolments)
      .innerJoin(users, eq(enrolments.userId, users.id))
      .where(and(
        eq(enrolments.status, "active"),
        isNotNull(enrolments.finishedAt),
        isNotNull(enrolments.showcaseRequestedAt),
        isNull(enrolments.showcasePublishedAt),
      ))
      .orderBy(asc(enrolments.showcaseRequestedAt)),
    [],
  );
}

/**
 * What the open internet sees. The columns are named one by one so that
 * nothing about a student reaches this page by being added to the table
 * later: no surname, no email, no grade, no team, no photographs.
 */
export async function showcase() {
  return safe(async () => {
    const rows = await db()
      .select({
        id: enrolments.id, title: enrolments.ownTitle, summary: enrolments.showcaseSummary,
        indicatorName: enrolments.indicatorName, baseline: enrolments.indicatorBaseline,
        target: enrolments.indicatorTarget, result: enrolments.indicatorResult,
        finishedAt: enrolments.finishedAt, showName: enrolments.showcaseName, name: users.name,
      })
      .from(enrolments)
      .innerJoin(users, eq(enrolments.userId, users.id))
      .where(and(
        eq(enrolments.status, "active"),
        isNotNull(enrolments.finishedAt),
        isNotNull(enrolments.showcasePublishedAt),
      ))
      .orderBy(desc(enrolments.showcasePublishedAt));
    return rows.map(({ name, showName, ...row }) => ({
      ...row,
      firstName: showName ? (name ?? "").trim().split(/\s+/)[0] : "",
    }));
  }, []);
}

// ── Badges ──────────────────────────────────────────────────────────────────

export async function myBadges(userId: string) {
  return safe(() => db().select().from(badges).where(eq(badges.userId, userId)),
    [] as (typeof badges.$inferSelect)[]);
}

export async function badgeClaims() {
  return safe(() =>
    db()
      .select({
        id: badges.id, badgeKey: badges.badgeKey, proof: badges.proof,
        claimedAt: badges.claimedAt, studentName: users.name, studentEmail: users.email,
      })
      .from(badges)
      .innerJoin(users, eq(badges.userId, users.id))
      .where(and(isNull(badges.awardedAt), eq(badges.returnedComment, ""), eq(users.active, true)))
      .orderBy(asc(badges.claimedAt)),
    [],
  );
}

// ── The school's totals ─────────────────────────────────────────────────────

export async function schoolTotals() {
  return safe(async () => {
    const [[projects], [people], [weeks], [proof], byBadge] = await Promise.all([
      db().select({
        started: sql<number>`cast(count(*) as int)`,
        underway: sql<number>`cast(count(*) filter (where ${enrolments.status} = 'active' and ${enrolments.approvedAt} is not null and ${enrolments.finishedAt} is null) as int)`,
        finished: sql<number>`cast(count(*) filter (where ${enrolments.finishedAt} is not null) as int)`,
        withdrawn: sql<number>`cast(count(*) filter (where ${enrolments.status} = 'withdrawn') as int)`,
        reached: sql<number>`cast(coalesce(sum(${enrolments.peopleReached}) filter (where ${enrolments.finishedAt} is not null), 0) as int)`,
        counted: sql<number>`cast(count(*) filter (where ${enrolments.finishedAt} is not null and ${enrolments.peopleReached} is not null) as int)`,
      }).from(enrolments).innerJoin(users, eq(enrolments.userId, users.id)).where(eq(users.role, "student")),
      db().select({
        students: sql<number>`cast(count(*) as int)`,
        // Written out by hand: Drizzle drops the table name from a column in a
        // one-table select, and a bare "id" in the subquery means e."id".
        onProject: sql<number>`cast(count(*) filter (where exists (
          select 1 from "enrolment" e where e."status" = 'active' and (e."userId" = "user"."id"
            or exists (select 1 from "projectMember" m where m."enrolmentId" = e."id" and m."userId" = "user"."id"))
        )) as int)`,
      }).from(users).where(and(eq(users.role, "student"), eq(users.active, true))),
      db().select({ n: sql<number>`cast(count(*) as int)` }).from(checkIns),
      db().select({ n: sql<number>`cast(count(*) as int)` }).from(evidence),
      db().select({ key: badges.badgeKey, n: sql<number>`cast(count(*) as int)` })
        .from(badges).where(isNotNull(badges.awardedAt)).groupBy(badges.badgeKey),
    ]);
    return { projects, people, checkIns: weeks.n, evidence: proof.n, badges: byBadge };
  }, null);
}

// ── Leaving campus ──────────────────────────────────────────────────────────

/**
 * Deliberately not wrapped in `safe`. An empty list here reads as "everybody
 * is on site", and a database that is down must never be able to say that.
 */
export async function campusToday() {
  return db()
    .select({
      id: campusPasses.id, day: campusPasses.day, reason: campusPasses.reason,
      backBy: campusPasses.backBy, status: campusPasses.status,
      decidedByName: campusPasses.decidedByName, requestedAt: campusPasses.requestedAt,
      leftAt: campusPasses.leftAt, returnedAt: campusPasses.returnedAt,
      studentName: users.name, studentEmail: users.email, grade: users.grade,
    })
    .from(campusPasses)
    .innerJoin(users, eq(campusPasses.userId, users.id))
    .where(or(
      eq(campusPasses.day, schoolDay()),
      // Somebody who left yesterday and never came back is still out.
      and(isNotNull(campusPasses.leftAt), isNull(campusPasses.returnedAt)),
    ))
    .orderBy(asc(campusPasses.requestedAt));
}

export async function myPasses(userId: string) {
  return db().select().from(campusPasses).where(eq(campusPasses.userId, userId))
    .orderBy(desc(campusPasses.requestedAt)).limit(10);
}

// ── Reminders ───────────────────────────────────────────────────────────────

/**
 * Who has not checked in this week, with the projects it is about. Projects
 * approved during the week are left out: nobody is late on their first day.
 */
export async function missingCheckIns() {
  const monday = weekOf();
  const running = (await db()
    .select({
      id: enrolments.id, userId: enrolments.userId, title: enrolments.ownTitle,
      approvedAt: enrolments.approvedAt,
    })
    .from(enrolments)
    .where(and(
      eq(enrolments.status, "active"),
      isNotNull(enrolments.approvedAt),
      isNull(enrolments.finishedAt),
    ))).filter((p) => schoolDay(p.approvedAt!) < monday);
  const [teams, done] = await Promise.all([
    teamsFor(running),
    db().select({ enrolmentId: checkIns.enrolmentId, userId: checkIns.userId })
      .from(checkIns).where(eq(checkIns.weekOf, monday)),
  ]);
  const written = new Set(done.map((d) => `${d.enrolmentId}:${d.userId}`));
  const missing = new Map<string, string[]>();
  for (const project of running) {
    for (const person of teams.get(project.id) ?? []) {
      if (written.has(`${project.id}:${person.userId}`)) continue;
      missing.set(person.userId, [...(missing.get(person.userId) ?? []), project.title]);
    }
  }
  return missing;
}

/**
 * The enrolment for a project by slug, regardless of who owns it. Staff need
 * this to open an own-idea project from the coach queue — those have no
 * catalogue entry, so without it the link 404s for everyone but the owner.
 */
export async function enrolmentBySlug(projectSlug: string) {
  return safe(async () => {
    const [row] = await db()
      .select()
      .from(enrolments)
      .where(eq(enrolments.projectSlug, projectSlug))
      .limit(1);
    return row ?? null;
  }, null as EnrolmentRow | null);
}

// ── Attendance ──────────────────────────────────────────────────────────────

export type AttendanceTally = {
  present: number; late: number; excused: number; absent: number; marked: number;
};

const EMPTY_TALLY: AttendanceTally = {
  present: 0, late: 0, excused: 0, absent: 0, marked: 0,
};

/**
 * A student's own record. Counts for the dashboard, plus the sessions
 * themselves — a number you cannot see the workings of is a number you
 * cannot dispute with your coach.
 */
export async function myAttendance(userId: string) {
  return safe(async () => {
    const rows = await db()
      .select({
        status: attendance.status,
        note: attendance.note,
        markedByName: attendance.markedByName,
        date: attendanceSessions.date,
        title: attendanceSessions.title,
      })
      .from(attendance)
      .innerJoin(attendanceSessions, eq(attendance.sessionId, attendanceSessions.id))
      .where(eq(attendance.userId, userId))
      .orderBy(desc(attendanceSessions.date));

    const tally = { ...EMPTY_TALLY };
    for (const row of rows) {
      tally[row.status] += 1;
      tally.marked += 1;
    }
    return { tally, sessions: rows };
  }, { tally: { ...EMPTY_TALLY }, sessions: [] as {
    status: AttendanceStatus; note: string; markedByName: string;
    date: string; title: string;
  }[] });
}

/** Every session, newest first, with how much of the register is filled in. */
export async function attendanceSessionList() {
  return safe(async () => {
    const sessions = await db()
      .select()
      .from(attendanceSessions)
      .orderBy(desc(attendanceSessions.date), desc(attendanceSessions.createdAt));
    if (sessions.length === 0) return [];

    const counts = await db()
      .select({
        sessionId: attendance.sessionId,
        status: attendance.status,
        n: sql<number>`cast(count(*) as int)`,
      })
      .from(attendance)
      .where(inArray(attendance.sessionId, sessions.map((s) => s.id)))
      .groupBy(attendance.sessionId, attendance.status);

    const by = new Map<string, AttendanceTally>();
    for (const row of counts) {
      const tally = by.get(row.sessionId) ?? { ...EMPTY_TALLY };
      tally[row.status] += row.n;
      tally.marked += row.n;
      by.set(row.sessionId, tally);
    }
    return sessions.map((s) => ({ ...s, tally: by.get(s.id) ?? { ...EMPTY_TALLY } }));
  }, [] as (typeof attendanceSessions.$inferSelect & { tally: AttendanceTally })[]);
}

/**
 * One session's register: every active student, with their mark if they have
 * one. Unmarked is a real state, not a silent "present" — a coach who opens a
 * register and closes it again has not marked anybody.
 */
export async function attendanceRegister(sessionId: string) {
  return safe(async () => {
    const [session] = await db()
      .select()
      .from(attendanceSessions)
      .where(eq(attendanceSessions.id, sessionId))
      .limit(1);
    if (!session) return null;

    const roster = await db()
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        grade: users.grade,
        status: attendance.status,
        note: attendance.note,
        markedByName: attendance.markedByName,
      })
      .from(users)
      .leftJoin(
        attendance,
        and(eq(attendance.userId, users.id), eq(attendance.sessionId, sessionId)),
      )
      .where(and(eq(users.role, "student"), eq(users.active, true)))
      .orderBy(asc(users.name));

    return { session, roster };
  }, null as {
    session: typeof attendanceSessions.$inferSelect;
    roster: {
      userId: string; name: string | null; email: string; grade: string | null;
      status: AttendanceStatus | null; note: string | null; markedByName: string | null;
    }[];
  } | null);
}

/** Every mark on every register, flat, for the spreadsheet export. */
export async function attendanceExport() {
  return db()
    .select({
      date: attendanceSessions.date, session: attendanceSessions.title,
      name: users.name, email: users.email, grade: users.grade,
      status: attendance.status, note: attendance.note, markedBy: attendance.markedByName,
    })
    .from(attendance)
    .innerJoin(attendanceSessions, eq(attendance.sessionId, attendanceSessions.id))
    .innerJoin(users, eq(attendance.userId, users.id))
    .orderBy(asc(attendanceSessions.date), asc(users.name));
}
