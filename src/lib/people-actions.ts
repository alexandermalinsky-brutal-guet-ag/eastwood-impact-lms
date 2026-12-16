"use server";

import { compare, hash } from "bcryptjs";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { db } from "@/db";
import { badges, campusPasses, users } from "@/db/schema";
import { badgeOf } from "@/lib/badges";
import { schoolDay, schoolTime } from "@/lib/dates";
import { asCoach, displayName, requireUser } from "@/lib/guards";
import { passwordProblem } from "@/lib/passwords";
import { attempt } from "@/lib/result";

/** Things that belong to a person rather than to one of their projects. */

// ── Account ─────────────────────────────────────────────────────────────────

export async function changeMyPassword(formData: FormData) {
  return attempt(async () => {
    const me = await requireUser();
    const current = String(formData.get("current") ?? "");
    const next = String(formData.get("next") ?? "");
    if (next !== String(formData.get("again") ?? "")) {
      throw new Error("The two new passwords are not the same.");
    }
    const problem = passwordProblem(next);
    if (problem) throw new Error(problem.replace(", or leave it blank for a generated one", ""));
    // bcrypt reads 72 bytes and silently ignores the rest.
    if (Buffer.byteLength(next) > 72) throw new Error("That is too long. Use 72 characters or fewer.");

    const [row] = await db()
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.id, me.id), eq(users.active, true)))
      .limit(1);
    if (!row?.passwordHash) {
      throw new Error("This account has no password yet. Ask whoever manages accounts to set one.");
    }
    if (!(await compare(current, row.passwordHash))) {
      throw new Error("That is not your current password.");
    }
    await db().update(users).set({ passwordHash: await hash(next, 10) }).where(eq(users.id, me.id));
  });
}

export async function setEmailAlerts(on: boolean) {
  return attempt(async () => {
    const me = await requireUser();
    await db().update(users).set({ emailAlerts: z.boolean().parse(on) }).where(eq(users.id, me.id));
    revalidatePath("/profile");
  });
}

// ── Badges ──────────────────────────────────────────────────────────────────

/** Claiming with proof. A coach decides. */
export async function claimBadge(key: string, formData: FormData) {
  return attempt(async () => {
    const me = await requireUser();
    if (me.role !== "student") throw new Error("Badges are for students.");
    const badge = badgeOf(key);
    if (!badge) throw new Error("There is no such badge.");
    const proof = z.string().trim().min(20, "Say enough for a coach to picture it.").max(1500)
      .parse(formData.get("proof"));

    const saved = await db().insert(badges)
      .values({ userId: me.id, badgeKey: badge.key, proof })
      .onConflictDoUpdate({
        target: [badges.userId, badges.badgeKey],
        set: { proof, claimedAt: new Date(), returnedComment: "" },
        // An awarded badge keeps the proof it was awarded for.
        setWhere: isNull(badges.awardedAt),
      })
      .returning({ id: badges.id });
    if (saved.length === 0) throw new Error("You already have that badge.");
    revalidatePath("/profile");
    revalidatePath("/coach");
  });
}

export async function decideBadge(badgeId: string, award: boolean, formData?: FormData) {
  return attempt(async () => {
    const coach = await asCoach();
    const decision = award
      ? { awardedAt: new Date(), awardedByName: displayName(coach), returnedComment: "" }
      : {
          returnedComment: `${displayName(coach)}: ${z.string().trim()
            .min(1, "Say what is missing.").max(1000).parse(formData?.get("comment"))}`,
        };
    const [row] = await db().update(badges).set(decision)
      .where(and(eq(badges.id, badgeId), isNull(badges.awardedAt), eq(badges.returnedComment, "")))
      .returning({ id: badges.id });
    if (!row) throw new Error("Somebody has already decided that one.");
    revalidatePath("/coach");
    revalidatePath("/profile");
  });
}

// ── Leaving campus ──────────────────────────────────────────────────────────

/** Still in play: waiting, agreed for today, or out and not back. */
const openPass = (userId: string) =>
  and(
    eq(campusPasses.userId, userId),
    isNull(campusPasses.returnedAt),
    or(
      isNotNull(campusPasses.leftAt),
      and(
        eq(campusPasses.day, schoolDay()),
        sql`${campusPasses.status} in ('requested', 'approved')`,
      ),
    ),
  );

export async function requestPass(formData: FormData) {
  return attempt(async () => {
    const me = await requireUser();
    if (me.role !== "student") throw new Error("Only students sign out.");
    const reason = z.string().trim().min(3, "Say where you are going.").max(300)
      .parse(formData.get("reason"));
    const backBy = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Say when you will be back.")
      .parse(formData.get("backBy"));
    if (backBy <= schoolTime()) throw new Error("That time has already passed today.");

    const [open] = await db().select({ id: campusPasses.id }).from(campusPasses)
      .where(openPass(me.id)).limit(1);
    if (open) throw new Error("You already have a request open.");

    await db().insert(campusPasses).values({ userId: me.id, day: schoolDay(), reason, backBy });
    revalidatePath("/campus");
  });
}

export async function decidePass(passId: string, approve: boolean, formData?: FormData) {
  return attempt(async () => {
    const coach = await asCoach();
    const note = z.string().trim().max(300).parse(formData?.get("note") ?? "");
    const [row] = await db().update(campusPasses).set({
      status: approve ? "approved" : "declined",
      decidedById: coach.id, decidedByName: displayName(coach), decisionNote: note,
    }).where(and(
      eq(campusPasses.id, passId),
      eq(campusPasses.status, "requested"),
      eq(campusPasses.day, schoolDay()),
    )).returning({ id: campusPasses.id });
    if (!row) throw new Error("That request is not open any more.");
    revalidatePath("/campus");
  });
}

/** Withdrawing a request, or an approval that was never used. */
export async function cancelPass(passId: string) {
  return attempt(async () => {
    const me = await requireUser();
    await db().update(campusPasses).set({ status: "cancelled" }).where(and(
      eq(campusPasses.id, passId), eq(campusPasses.userId, me.id), isNull(campusPasses.leftAt),
    ));
    revalidatePath("/campus");
  });
}

/** Only on a pass a member of staff has approved, and only that day. */
export async function leaveCampus(passId: string) {
  return attempt(async () => {
    const me = await requireUser();
    const [row] = await db().update(campusPasses).set({ leftAt: new Date() }).where(and(
      eq(campusPasses.id, passId),
      eq(campusPasses.userId, me.id),
      eq(campusPasses.status, "approved"),
      eq(campusPasses.day, schoolDay()),
      isNull(campusPasses.leftAt),
    )).returning({ id: campusPasses.id });
    if (!row) throw new Error("This has not been approved for today, so do not leave yet.");
    revalidatePath("/campus");
  });
}

/** The student says they are back — or staff do, for somebody who forgot. */
export async function returnToCampus(passId: string) {
  return attempt(async () => {
    const me = await requireUser();
    await db().update(campusPasses).set({ returnedAt: new Date() }).where(and(
      eq(campusPasses.id, passId),
      isNotNull(campusPasses.leftAt),
      isNull(campusPasses.returnedAt),
      ...(me.role === "student" ? [eq(campusPasses.userId, me.id)] : []),
    ));
    revalidatePath("/campus");
  });
}
