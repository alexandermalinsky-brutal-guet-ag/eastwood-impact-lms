import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { auth } from "@/auth";
import { db } from "@/db";
import { enrolments, projectMembers, users } from "@/db/schema";
import { canManageUsers } from "@/lib/access";

/**
 * Who is asking, and may they. Every Server Action is a public endpoint, so
 * each one starts with a call to something in this file — hiding a button is
 * not a permission check.
 */

export async function requireUser() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("You have been signed out. Sign in again.");
  return session.user;
}

export async function asCoach() {
  const user = await requireUser();
  if (user.role === "student") throw new Error("Only a coach can do that.");
  return user;
}

export async function requireAccountManager() {
  const user = await requireUser();
  if (!canManageUsers(user)) throw new Error("Not allowed to manage accounts.");
  return user;
}

export const displayName = (u: { name?: string | null; email?: string | null }) =>
  u.name ?? u.email ?? "Someone";

async function enrolmentById(enrolmentId: string) {
  const [row] = await db()
    .select()
    .from(enrolments)
    .where(eq(enrolments.id, enrolmentId))
    .limit(1);
  if (!row) throw new Error("That project no longer exists.");
  return row;
}

async function isMember(enrolmentId: string, userId: string) {
  const [row] = await db()
    .select({ id: projectMembers.id })
    .from(projectMembers)
    .where(and(eq(projectMembers.enrolmentId, enrolmentId), eq(projectMembers.userId, userId)))
    .limit(1);
  return Boolean(row);
}

/** Whoever started the project. Leaving, the team and the showcase are theirs. */
export async function ownedEnrolment(enrolmentId: string) {
  const user = await requireUser();
  const row = await enrolmentById(enrolmentId);
  if (row.userId !== user.id) {
    throw new Error("Only the person who started this project can do that.");
  }
  return { user, row };
}

/** Anyone doing the work: the owner or a teammate. Not staff. */
export async function teamEnrolment(enrolmentId: string) {
  const user = await requireUser();
  const row = await enrolmentById(enrolmentId);
  if (row.userId !== user.id && !(await isMember(row.id, user.id))) {
    throw new Error("You are not on this project.");
  }
  return { user, row };
}

/** Anyone allowed to look: the team, or staff. */
export async function visibleEnrolment(enrolmentId: string) {
  const user = await requireUser();
  const row = await enrolmentById(enrolmentId);
  if (
    user.role === "student" &&
    row.userId !== user.id &&
    !(await isMember(row.id, user.id))
  ) {
    throw new Error("You are not on this project.");
  }
  return { user, row };
}

/** Work only happens on a project that is approved and still going. */
export function assertUnderway(row: typeof enrolments.$inferSelect) {
  if (row.status !== "active") throw new Error("This project has been withdrawn.");
  if (!row.approvedAt) throw new Error("This opens once a coach has approved the proposal.");
  if (row.finishedAt) throw new Error("This project is finished. Reopen it to add more.");
}

/** Everyone on a project, for emailing them. */
export async function teamUserIds(row: { id: string; userId: string }) {
  const members = await db()
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(eq(projectMembers.enrolmentId, row.id));
  return [row.userId, ...members.map((m) => m.userId)];
}

/** The project's coach — or every coach, when nobody has been assigned. */
export async function coachUserIds(row: { coachId: string | null }) {
  if (row.coachId) return [row.coachId];
  const all = await db()
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "coach"), eq(users.active, true)));
  return all.map((u) => u.id);
}

/**
 * Resolves the coach a student picked. The id comes off a form, so it is
 * checked here rather than trusted: it has to be a real, active coach. The
 * name is stored alongside it so the record still reads properly if the
 * account is later archived or removed.
 */
export async function assignedCoach(coachId: unknown) {
  const id = z.string().trim().max(60).parse(coachId ?? "");
  if (!id) return { coachId: null, coachName: "" };

  const [coach] = await db()
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(eq(users.id, id), eq(users.role, "coach"), eq(users.active, true)))
    .limit(1);
  if (!coach) throw new Error("Pick a coach from the list.");

  return { coachId: coach.id, coachName: coach.name ?? coach.email };
}
