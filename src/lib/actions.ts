"use server";

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { hash } from "bcryptjs";

import { db } from "@/db";
import {
  attendance,
  attendanceSessions,
  coachResources,
  enrolments,
  projectIdeas,
  proposalReviews,
  users,
  type AttendanceStatus,
} from "@/db/schema";
import { canManageUsers } from "@/lib/access";
import { notify } from "@/lib/email";
import {
  asCoach,
  assignedCoach,
  coachUserIds,
  displayName,
  ownedEnrolment,
  requireAccountManager,
  requireUser,
  teamEnrolment,
  teamUserIds,
} from "@/lib/guards";
import { generatePassword, passwordProblem } from "@/lib/passwords";
import { attempt } from "@/lib/result";
import {
  MAX_BYTES,
  MAX_ROWS,
  ROSTER_CHUNK,
  describeChanges,
  newAccount,
  readRoster,
  rosterPatch,
  type RosterChunkResult,
  type RosterPreview,
  type RosterRow,
} from "@/lib/roster";
import { deleteFile, folderFor, inFolder } from "@/lib/storage";

const ROLES = ["student", "coach", "admin"] as const;
const PHASES = ["exploration", "execution", "legacy"] as const;

/**
 * Leaving a project.
 *
 * An unapproved proposal is an abandoned draft, so it goes. Once a coach has
 * approved it, somebody else has spent time on it: the project leaves the
 * dashboard but the record, and the reason, survive.
 */
export async function leaveProject(enrolmentId: string, formData?: FormData) {
  return attempt(async () => {
    const { row } = await ownedEnrolment(enrolmentId);
    if (row.finishedAt) throw new Error("This project is finished, so there is nothing to leave.");

    if (!row.approvedAt) {
      // Leaving a draft deletes it, and a draft with a team on it is not only
      // this person's to delete.
      if ((await teamUserIds(row)).length > 1) {
        throw new Error("Other people are on this project. Take them off the team first.");
      }
      await db().delete(enrolments).where(eq(enrolments.id, row.id));
    } else {
      const reason = z
        .string()
        .trim()
        .min(10, "Say what happened — your coach sees this.")
        .max(2000)
        .parse(formData?.get("reason"));

      await db()
        .update(enrolments)
        .set({ status: "withdrawn", withdrawnAt: new Date(), withdrawnReason: reason })
        .where(eq(enrolments.id, row.id));
    }

    revalidatePath(`/projects/${row.projectSlug}`);
    revalidatePath("/dashboard");
    revalidatePath("/profile");
    revalidatePath("/coach");
    redirect("/dashboard");
  });
}

/** Brings a withdrawn project back, after a coach-led review. */
export async function rejoinProject(enrolmentId: string) {
  return attempt(async () => {
    const { row } = await ownedEnrolment(enrolmentId);
    await db()
      .update(enrolments)
      .set({ status: "active", withdrawnAt: null, withdrawnReason: "" })
      .where(eq(enrolments.id, row.id));
    revalidatePath(`/projects/${row.projectSlug}`);
    revalidatePath("/dashboard");
    revalidatePath("/profile");
    revalidatePath("/coach");
  });
}

// --- Student profiles ------------------------------------------------------

/**
 * Moves a student to a different phase of the programme. This is a coach's
 * judgement about demonstrated readiness, not an automatic consequence of the
 * student's year group — so it is deliberately a manual action, and students
 * cannot do it to themselves.
 */
export async function setPhase(
  userId: string,
  phase: "exploration" | "execution" | "legacy",
) {
  return attempt(async () => {
    const actor = await requireUser();
    // The owner holds a student account but still runs the Accounts page.
    if (actor.role === "student" && !canManageUsers(actor)) {
      throw new Error("Only a coach can change a student's phase.");
    }

    await db()
      .update(users)
      .set({ phase: z.enum(PHASES).parse(phase) })
      .where(and(eq(users.id, userId), eq(users.role, "student")));
    revalidatePath("/admin/users");
    revalidatePath("/coach");
    revalidatePath("/profile");
  });
}

/** Archives a leaver without deleting their record, or brings one back. */
export async function setActive(userId: string, active: boolean) {
  return attempt(async () => {
    const actor = await requireAccountManager();
    // Archiving yourself locks you out of the page that could undo it.
    if (userId === actor.id) throw new Error("You cannot archive your own account.");

    await db().update(users).set({ active }).where(eq(users.id, userId));
    revalidatePath("/admin/users");
  });
}

// --- Create: the Impact Proposal and its approval gate --------------------

/** Starts a project from the student's own idea rather than the catalogue. */
export async function startOwnProject(formData: FormData) {
  return attempt(async () => {
    const user = await requireUser();
    const title = z.string().trim().min(3).max(120).parse(formData.get("title"));
    // Optional: a working title alone is enough to get started.
    const summary = z.string().trim().max(300).parse(formData.get("summary") ?? "");
    const coach = await assignedCoach(formData.get("coachId"));

    // Own-idea projects get a slug that cannot collide with a catalogue entry.
    const slug = `own-${user.id.slice(0, 8)}-${Date.now().toString(36)}`;
    await db().insert(enrolments).values({
      userId: user.id, projectSlug: slug, ownTitle: title, ownSummary: summary,
      role: user.role === "student" ? "member" : "lead",
      ...coach,
    });

    revalidatePath("/dashboard");
    revalidatePath("/coach");
    return slug;
  });
}

/**
 * Puts an idea on the noticeboard instead of starting it. No coach, because
 * nobody has taken it on — it is a suggestion, not a commitment.
 */
export async function addProjectIdea(formData: FormData) {
  return attempt(async () => {
    const user = await requireUser();
    const title = z.string().trim().min(3, "Give the idea a title.").max(120).parse(formData.get("title"));
    const summary = z.string().trim().max(2000).parse(formData.get("summary") ?? "");

    await db().insert(projectIdeas).values({
      title, summary,
      suggestedById: user.id,
      suggestedByName: user.name ?? user.email ?? "Someone",
    });

    revalidatePath("/projects");
  });
}

/** Taking an idea down. Yours, or anyone's if you are staff. */
export async function removeProjectIdea(ideaId: string) {
  return attempt(async () => {
    const user = await requireUser();
    const id = z.string().trim().max(60).parse(ideaId);

    const [idea] = await db()
      .select({ suggestedById: projectIdeas.suggestedById })
      .from(projectIdeas)
      .where(eq(projectIdeas.id, id))
      .limit(1);
    if (!idea) throw new Error("That idea is already gone.");

    if (idea.suggestedById !== user.id && user.role === "student") {
      throw new Error("That is not your idea to remove.");
    }

    await db().delete(projectIdeas).where(eq(projectIdeas.id, id));
    revalidatePath("/projects");
  });
}

/** Submitted, undecided, and not withdrawn. */
const awaitingReview = (enrolmentId: string) =>
  and(
    eq(enrolments.id, enrolmentId),
    eq(enrolments.status, "active"),
    isNotNull(enrolments.proposalSubmittedAt),
    isNull(enrolments.approvedAt),
  );

const proposalSchema = z.object({
  problem: z.string().max(400), whoAffected: z.string().max(400),
  whatChanges: z.string().max(400), deliverable: z.string().max(400),
  skills: z.string().max(400), needs: z.string().max(400), risk: z.string().max(400),
  indicatorName: z.string().max(200), indicatorBaseline: z.string().max(100),
  indicatorTarget: z.string().max(100),
});

export async function saveImpactProposal(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { row } = await teamEnrolment(enrolmentId);
    // The page hides Edit once it is approved; this is what enforces it. A coach
    // agreed to particular words, and they stay the words that were agreed.
    if (row.approvedAt) throw new Error("This proposal is approved, so it can no longer be changed.");

    const values = proposalSchema.parse(
      Object.fromEntries(
        Object.keys(proposalSchema.shape).map((k) => [k, String(formData.get(k) ?? "")]),
      ),
    );
    // The coach's comment stays put. Clearing it here meant the first save wiped
    // the list of things the student was in the middle of fixing.
    await db().update(enrolments).set(values).where(eq(enrolments.id, row.id));
    revalidatePath(`/projects/${row.projectSlug}`);
  });
}

/** Sends the proposal to a coach, who approves it or sends it back. */
export async function submitProposal(enrolmentId: string) {
  return attempt(async () => {
    const { user, row } = await teamEnrolment(enrolmentId);
    if (row.approvedAt) throw new Error("This proposal is already approved.");
    if (!row.problem.trim() || !row.indicatorTarget.trim()) {
      throw new Error("A proposal needs at least the problem and a target before it can be submitted.");
    }

    // Claimed in one statement, so a double click is one submission and one email.
    const [sent] = await db().update(enrolments)
      .set({ proposalSubmittedAt: new Date(), returnedComment: "", returnedAt: null })
      .where(and(eq(enrolments.id, row.id), isNull(enrolments.proposalSubmittedAt)))
      .returning({ id: enrolments.id });
    if (!sent) return;

    await db().insert(proposalReviews).values({
      enrolmentId: row.id, kind: "submitted", byName: displayName(user),
    });
    notify(coachUserIds(row), {
      subject: `Proposal to read: ${row.ownTitle}`,
      body: `${displayName(user)} has sent you an Impact Proposal, "${row.ownTitle}". They cannot start until you approve it or send it back.`,
      path: `/projects/${row.projectSlug}`,
    });
    revalidatePath(`/projects/${row.projectSlug}`);
    revalidatePath("/coach");
  });
}

/** Approving records the coach's name, not just a date (brief, section 8). */
export async function approveProposal(enrolmentId: string) {
  return attempt(async () => {
    const coach = await asCoach();
    // The conditions are in the update itself: two coaches clicking at once
    // cannot both approve, and a draft nobody submitted cannot be approved.
    const [row] = await db().update(enrolments).set({
      approvedAt: new Date(), approvedBy: coach.id, approvedByName: displayName(coach),
      returnedComment: "", returnedAt: null,
    }).where(awaitingReview(enrolmentId)).returning();
    if (!row) throw new Error("That proposal is not waiting for approval any more.");

    await db().insert(proposalReviews).values({
      enrolmentId: row.id, kind: "approved", byName: displayName(coach),
    });
    notify(teamUserIds(row), {
      subject: `Approved: ${row.ownTitle}`,
      body: `${displayName(coach)} has approved "${row.ownTitle}". The work starts now, and so does a short check-in every week.`,
      path: `/projects/${row.projectSlug}`,
    });
    revalidatePath(`/projects/${row.projectSlug}`);
    revalidatePath("/coach");
  });
}

/** Returning is not a rejection — the student revises and resubmits. */
export async function returnProposal(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const coach = await asCoach();
    const comment = z.string().trim().min(1, "Say what needs more work.").max(2000)
      .parse(formData.get("comment"));

    const [row] = await db().update(enrolments).set({
      proposalSubmittedAt: null, returnedComment: `${displayName(coach)}: ${comment}`, returnedAt: new Date(),
    }).where(awaitingReview(enrolmentId)).returning();
    if (!row) throw new Error("That proposal is not waiting for approval any more.");

    await db().insert(proposalReviews).values({
      enrolmentId: row.id, kind: "returned", comment, byName: displayName(coach),
    });
    notify(teamUserIds(row), {
      subject: `Sent back: ${row.ownTitle}`,
      body: `${displayName(coach)} has read "${row.ownTitle}" and wants some changes:\n\n${comment}`,
      path: `/projects/${row.projectSlug}`,
    });
    revalidatePath(`/projects/${row.projectSlug}`);
    revalidatePath("/coach");
  });
}

// ── Attendance ──────────────────────────────────────────────────────────────

const ATTENDANCE_STATUSES = ["present", "late", "excused", "absent"] as const;
const statusSchema = z.enum(ATTENDANCE_STATUSES);
/** "2026-10-28" — a register belongs to a day, not a moment. */
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

/** Opens a register for one of the weekly structured work sessions. */
export async function createAttendanceSession(formData: FormData) {
  return attempt(async () => {
    const coach = await asCoach();
    const date = dateSchema.parse(formData.get("date"));
    const title = z.string().trim().max(120).parse(formData.get("title") ?? "");

    const [created] = await db()
      .insert(attendanceSessions)
      .values({ date, title, createdByName: displayName(coach) })
      .returning({ id: attendanceSessions.id });

    revalidatePath("/attendance");
    redirect(`/attendance/${created.id}`);
  });
}

/** Marks one student, or changes a mark already made. */
export async function markAttendance(
  sessionId: string,
  userId: string,
  status: AttendanceStatus,
  note = "",
) {
  return attempt(async () => {
    const coach = await asCoach();
    const value = statusSchema.parse(status);
    const comment = z.string().trim().max(500).parse(note);

    await db()
      .insert(attendance)
      .values({
        sessionId, userId, status: value, note: comment,
        markedByName: displayName(coach), markedAt: new Date(),
      })
      // Re-marking is an edit, not a second row: the unique index decides.
      .onConflictDoUpdate({
        target: [attendance.sessionId, attendance.userId],
        set: {
          status: value, note: comment,
          markedByName: displayName(coach), markedAt: new Date(),
        },
      });

    revalidatePath(`/attendance/${sessionId}`);
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
  });
}

/**
 * Fills in everyone still unmarked as present. A register of 25 should not
 * take 25 clicks — but this writes real rows with the coach's name on them,
 * so "present" is always something somebody actually said.
 */
export async function markRestPresent(sessionId: string) {
  return attempt(async () => {
    const coach = await asCoach();

    const unmarked = await db()
      .select({ id: users.id })
      .from(users)
      .leftJoin(
        attendance,
        and(eq(attendance.userId, users.id), eq(attendance.sessionId, sessionId)),
      )
      .where(and(
        eq(users.role, "student"),
        eq(users.active, true),
        sql`${attendance.id} is null`,
      ));

    if (unmarked.length > 0) {
      await db().insert(attendance).values(
        unmarked.map((u) => ({
          sessionId, userId: u.id, status: "present" as const,
          markedByName: displayName(coach), markedAt: new Date(),
        })),
      );
    }

    revalidatePath(`/attendance/${sessionId}`);
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
  });
}

/** Removes a register opened by mistake, and every mark on it. */
export async function deleteAttendanceSession(sessionId: string) {
  return attempt(async () => {
    await asCoach();
    await db().delete(attendanceSessions).where(eq(attendanceSessions.id, sessionId));
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
    redirect("/attendance");
  });
}

// ── Accounts ────────────────────────────────────────────────────────────────

const newUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("That is not an email address.").max(200),
  name: z.string().trim().min(1, "Give them a name.").max(120),
  role: z.enum(ROLES),
  grade: z.string().trim().max(10),
  phase: z.enum(PHASES),
  password: z.string().max(200),
});

/**
 * Creates an account and returns its password once, for the admin to hand
 * over. The plaintext is never stored and never logged — the hash goes to the
 * database and the string goes back up the wire to the person who asked for
 * it, and nowhere else.
 */
export async function createUser(formData: FormData) {
  return attempt(async () => {
    await requireAccountManager();

    const input = newUserSchema.parse({
      email: formData.get("email"),
      name: formData.get("name"),
      role: formData.get("role"),
      grade: formData.get("grade") ?? "",
      phase: formData.get("phase") ?? "exploration",
      password: formData.get("password") ?? "",
    });

    const [existing] = await db()
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing) throw new Error(`${input.email} already has an account.`);

    const chosen = input.password.trim();
    if (chosen) {
      const problem = passwordProblem(chosen);
      if (problem) throw new Error(problem);
    }
    const password = chosen || generatePassword();

    await db().insert(users).values({
      email: input.email,
      name: input.name,
      role: input.role,
      passwordHash: await hash(password, 10),
      grade: input.role === "student" ? input.grade || null : null,
      phase: input.phase,
      academicYear: process.env.ACADEMIC_YEAR ?? "2026/27",
    });

    revalidatePath("/admin/users");
    return { email: input.email, password, generated: !chosen };
  });
}

/** Changes what someone can do. Not to yourself — that is how you get locked out. */
export async function setRole(userId: string, role: (typeof ROLES)[number]) {
  return attempt(async () => {
    const actor = await requireAccountManager();
    if (userId === actor.id) throw new Error("You cannot change your own role.");

    await db().update(users).set({ role: z.enum(ROLES).parse(role) }).where(eq(users.id, userId));
    revalidatePath("/admin/users");
  });
}

/** Issues a new password and hands it back once. Does not email anyone. */
export async function resetPassword(userId: string) {
  return attempt(async () => {
    await requireAccountManager();
    const password = generatePassword();

    const [row] = await db()
      .update(users)
      .set({ passwordHash: await hash(password, 10) })
      .where(eq(users.id, userId))
      .returning({ email: users.email });
    if (!row) throw new Error("Account not found.");

    return { email: row.email, password, generated: true };
  });
}

/**
 * Records a file a coach has just uploaded. The bytes are already in the blob
 * store by the time this runs — the browser put them there — so this only
 * writes the row that makes them findable.
 */
export async function saveCoachResource(formData: FormData) {
  return attempt(async () => {
    const user = await asCoach();

    const title = z
      .string()
      .trim()
      .min(3, "Give the file a title.")
      .max(120)
      .parse(formData.get("title"));
    const note = z.string().trim().max(500).parse(formData.get("note") ?? "");
    const pathname = z.string().trim().min(1).max(600).parse(formData.get("pathname"));
    if (!inFolder(pathname, folderFor.resource())) {
      throw new Error("That file did not upload properly. Try again.");
    }
    const fileName = z.string().trim().max(260).parse(formData.get("fileName") ?? "");
    const contentType = z.string().trim().max(160).parse(formData.get("contentType") ?? "");
    const size = z.coerce.number().int().min(0).max(26_214_400).catch(0).parse(formData.get("size") ?? 0);

    await db().insert(coachResources).values({
      title, note, url: "", pathname, fileName, contentType, size,
      uploadedById: user.id,
      uploadedByName: user.name ?? user.email ?? "A coach",
    });

    revalidatePath("/toolkit");
  });
}

/**
 * Takes a file down — the row and the blob together. If the blob delete fails
 * the row stays, because a listed file that 404s is a smaller problem than an
 * orphaned blob nobody can see to clean up.
 */
export async function removeCoachResource(resourceId: string) {
  return attempt(async () => {
    await asCoach();
    const id = z.string().trim().max(60).parse(resourceId);

    const [row] = await db()
      .select({ pathname: coachResources.pathname })
      .from(coachResources)
      .where(eq(coachResources.id, id))
      .limit(1);
    if (!row) throw new Error("That file is already gone.");

    await deleteFile(row.pathname);
    await db().delete(coachResources).where(eq(coachResources.id, id));

    revalidatePath("/toolkit");
  });
}

// ── Importing a roster ──────────────────────────────────────────────────────

const csvSchema = z.string().max(MAX_BYTES, "That file is too large to import.");

/** One query rather than one per row, so a long roster stays fast. */
async function splitRoster(rows: RosterRow[]) {
  const existing = await db()
    .select({
      email: users.email, name: users.name, role: users.role,
      grade: users.grade, phase: users.phase, active: users.active,
    })
    .from(users)
    .where(inArray(users.email, rows.map((r) => r.email)));
  const known = new Map(existing.map((e) => [e.email, e]));
  return {
    create: rows.filter((r) => !known.has(r.email)),
    update: rows.flatMap((row) => {
      const current = known.get(row.email);
      return current ? [{ row, current }] : [];
    }),
  };
}

/** Reads the file and reports what would happen. Writes nothing. */
export async function previewRoster(csv: string) {
  return attempt(async (): Promise<RosterPreview> => {
    const actor = await requireAccountManager();

    const { rows, problems } = readRoster(csvSchema.parse(csv));
    if (problems.length) return { problems, create: [], update: [] };
    if (rows.length === 0) {
      return { problems: ["That file has a header but nobody under it."], create: [], update: [] };
    }

    const { create, update } = await splitRoster(rows);
    return {
      problems: [],
      create: create.map((r) => ({ email: r.email, changes: [], archived: false, ...newAccount(r) })),
      update: update.map(({ row, current }) => {
        const patch = rosterPatch(row, actor.email);
        return {
          email: row.email,
          name: patch.name ?? current.name ?? row.email,
          role: patch.role ?? current.role,
          phase: patch.phase ?? current.phase,
          grade: patch.grade ?? current.grade,
          changes: describeChanges(patch, current),
          archived: !current.active,
        };
      }),
    };
  });
}

/**
 * Writes one slice of the roster and hands back the passwords it generated.
 *
 * The whole file comes up on every call and is parsed and validated again
 * here. That is deliberate: the preview the admin approved lives in a browser
 * and cannot be trusted to describe what is being written now.
 *
 * Re-running a slice is safe. An email already on the platform is updated, not
 * duplicated; an existing password is never touched; a column the file leaves
 * out or blank leaves that person as they are; and somebody archived stays
 * archived. See `rosterPatch`.
 */
export async function importRosterChunk(
  csv: string,
  offset: number,
  academicYear?: string,
) {
  return attempt(async (): Promise<RosterChunkResult> => {
    const actor = await requireAccountManager();

    const text = csvSchema.parse(csv);
    const start = z.number().int().min(0).max(MAX_ROWS).parse(offset);
    const year = z.string().trim().max(20).parse(academicYear ?? "") || null;

    const { rows, problems } = readRoster(text);
    if (problems.length) throw new Error(problems[0]);

    const slice = rows.slice(start, start + ROSTER_CHUNK);
    if (slice.length === 0) {
      revalidatePath("/admin/users");
      return { created: 0, updated: 0, credentials: [], done: true, total: rows.length };
    }

    const { create, update } = await splitRoster(slice);
    const credentials: { email: string; name: string; password: string }[] = [];

    for (const row of create) {
      const password = generatePassword();
      await db()
        .insert(users)
        .values({
          email: row.email,
          ...newAccount(row),
          academicYear: year,
          passwordHash: await hash(password, 10),
        });
      credentials.push({ email: row.email, name: newAccount(row).name, password });
    }

    for (const { row } of update) {
      const patch = { ...rosterPatch(row, actor.email), ...(year ? { academicYear: year } : {}) };
      if (Object.keys(patch).length === 0) continue;
      await db().update(users).set(patch).where(eq(users.email, row.email));
    }

    const done = start + ROSTER_CHUNK >= rows.length;
    if (done) revalidatePath("/admin/users");

    return {
      created: create.length,
      updated: update.length,
      credentials,
      done,
      total: rows.length,
    };
  });
}
