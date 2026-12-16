"use server";

import { and, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  draftFeedback,
  enrolments,
  evidence,
  projectMembers,
  users,
} from "@/db/schema";
import { DAILY_LIMIT, aiFeedbackEnabled, feedbackOn } from "@/lib/ai-feedback";
import { weekOf } from "@/lib/dates";
import { notify } from "@/lib/email";
import {
  asCoach,
  assertUnderway,
  assignedCoach,
  displayName,
  ownedEnrolment,
  requireUser,
  teamEnrolment,
  visibleEnrolment,
} from "@/lib/guards";
import { attempt } from "@/lib/result";
import { ALLOWED_TYPES, MAX_FILE_BYTES, deleteFile, folderFor, inFolder } from "@/lib/storage";

/**
 * Everything that happens to a project around its proposal: its name, its
 * team, the weekly check-in, the proof, the result and the showcase. The
 * proposal itself and its approval stay in actions.ts.
 */

type Enrolment = typeof enrolments.$inferSelect;

function refresh(row: { projectSlug: string }) {
  revalidatePath(`/projects/${row.projectSlug}`);
  revalidatePath("/dashboard");
  revalidatePath("/coach");
}

/**
 * Takes a project off the public page. Used whenever something a coach
 * published changes, because they agreed to what they read.
 */
const OFF_SHOWCASE = {
  showcasePublishedAt: null,
  showcasePublishedByName: "",
} as const;

// ── The project itself ──────────────────────────────────────────────────────

/** Renaming it, and changing who coaches it. The owner or a coach. */
export async function updateProjectDetails(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { user, row } = await visibleEnrolment(enrolmentId);
    if (user.role === "student" && row.userId !== user.id) {
      throw new Error("Only the person who started this project, or a coach, can do that.");
    }

    const title = z.string().trim()
      .min(3, "Give it a name of at least three letters.").max(120)
      .parse(formData.get("title"));
    const coachId = String(formData.get("coachId") ?? "");
    // An unchanged coach is left alone rather than looked up again: they may
    // since have been archived, and that should not block a rename.
    const coach = coachId === (row.coachId ?? "") ? null : await assignedCoach(coachId);

    await db().update(enrolments).set({
      ownTitle: title,
      ...(coach ?? {}),
      // A new name is new public text: it counts as a fresh request, so a
      // coach who had the old one open cannot publish the new one unseen.
      ...(title !== row.ownTitle
        ? { ...OFF_SHOWCASE, showcaseRequestedAt: row.showcaseRequestedAt ? new Date() : null }
        : {}),
    }).where(eq(enrolments.id, row.id));

    if (coach?.coachId && row.proposalSubmittedAt && !row.approvedAt) {
      notify([coach.coachId], {
        subject: `Proposal to read: ${title}`,
        body: `"${title}" is now yours to coach, and its proposal is waiting for you.`,
        path: `/projects/${row.projectSlug}`,
      });
    }
    refresh(row);
  });
}

// ── Team ────────────────────────────────────────────────────────────────────

const MAX_TEAM = 8;

/**
 * Adding somebody by their school email. Typed rather than picked from a list
 * on purpose: a list would hand every student the whole school's addresses.
 */
export async function addTeammate(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { user, row } = await ownedEnrolment(enrolmentId);
    if (row.status !== "active" || row.finishedAt) {
      throw new Error("People can only be added while a project is running.");
    }
    const email = z.string().trim().toLowerCase().email("That is not an email address.")
      .parse(formData.get("email"));

    const [person] = await db()
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.email, email), eq(users.role, "student"), eq(users.active, true)))
      .limit(1);
    if (!person) throw new Error("No student here has that email. Check it with them.");
    if (person.id === row.userId) throw new Error("You are already on this project.");

    const [{ n }] = await db()
      .select({ n: sql<number>`cast(count(*) as int)` })
      .from(projectMembers)
      .where(eq(projectMembers.enrolmentId, row.id));
    if (n + 1 >= MAX_TEAM) throw new Error(`A project can have ${MAX_TEAM} people on it.`);

    const added = await db().insert(projectMembers)
      .values({ enrolmentId: row.id, userId: person.id })
      .onConflictDoNothing()
      .returning({ id: projectMembers.id });
    if (added.length === 0) throw new Error("They are already on this project.");

    notify([person.id], {
      subject: `You have been added to ${row.ownTitle}`,
      body: `${displayName(user)} has added you to "${row.ownTitle}". If that is a mistake, you can leave from the project page.`,
      path: `/projects/${row.projectSlug}`,
    });
    refresh(row);
  });
}

/** The owner takes somebody off, or a teammate leaves. */
export async function removeTeammate(enrolmentId: string, userId: string) {
  return attempt(async () => {
    const { user, row } = await teamEnrolment(enrolmentId);
    if (row.userId !== user.id && userId !== user.id) {
      throw new Error("Only the person who started this project can take others off it.");
    }
    await db().delete(projectMembers).where(
      and(eq(projectMembers.enrolmentId, row.id), eq(projectMembers.userId, userId)),
    );
    refresh(row);
  });
}

// ── Weekly check-in ─────────────────────────────────────────────────────────

const checkInSchema = z.object({
  did: z.string().trim().min(1, "Say what you did — “nothing this week” is an answer.").max(1000),
  next: z.string().trim().min(1, "Say what is next, even if it is small.").max(1000),
  blocker: z.string().trim().max(1000),
  confidence: z.union([z.literal(""), z.enum(["1", "2", "3", "4", "5"])]),
});

/** One per person per week. Writing again the same week edits it. */
export async function saveCheckIn(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { user, row } = await teamEnrolment(enrolmentId);
    assertUnderway(row);

    const values = checkInSchema.parse(
      Object.fromEntries(
        Object.keys(checkInSchema.shape).map((k) => [k, String(formData.get(k) ?? "")]),
      ),
    );
    const fields = {
      did: values.did,
      next: values.next,
      blocker: values.blocker,
      confidence: values.confidence ? Number(values.confidence) : null,
    };

    await db().insert(checkIns)
      .values({
        enrolmentId: row.id, userId: user.id, byName: displayName(user), weekOf: weekOf(), ...fields,
      })
      .onConflictDoUpdate({
        target: [checkIns.enrolmentId, checkIns.userId, checkIns.weekOf],
        set: {
          ...fields,
          // A different blocker is a new question, so the old answer to the
          // last one must not go on clearing the flag.
          coachReply: sql`case when ${checkIns.blocker} = ${fields.blocker} then ${checkIns.coachReply} else '' end`,
          repliedByName: sql`case when ${checkIns.blocker} = ${fields.blocker} then ${checkIns.repliedByName} else '' end`,
          repliedAt: sql`case when ${checkIns.blocker} = ${fields.blocker} then ${checkIns.repliedAt} else null end`,
        },
      });
    refresh(row);
  });
}

/** A coach answering a check-in. This is what clears "Stuck". */
export async function replyToCheckIn(checkInId: string, formData: FormData) {
  return attempt(async () => {
    const coach = await asCoach();
    const reply = z.string().trim().min(1, "Write something back.").max(1000)
      .parse(formData.get("reply"));
    const [checkIn] = await db().update(checkIns)
      .set({ coachReply: reply, repliedByName: displayName(coach), repliedAt: new Date() })
      .where(eq(checkIns.id, checkInId))
      .returning({ enrolmentId: checkIns.enrolmentId });
    if (!checkIn) throw new Error("That check-in no longer exists.");

    const { row } = await visibleEnrolment(checkIn.enrolmentId);
    refresh(row);
  });
}

// ── Evidence ────────────────────────────────────────────────────────────────

const captionSchema = z.string().trim()
  .min(3, "Say what it shows.").max(300);

export async function addEvidence(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { user, row } = await teamEnrolment(enrolmentId);
    assertUnderway(row);
    const caption = captionSchema.parse(formData.get("caption"));
    const base = {
      enrolmentId: row.id, userId: user.id, byName: displayName(user), caption,
    };

    if (formData.get("kind") === "link") {
      const url = z.string().trim().max(2000).url("That is not a web address.")
        // Anything else here could run when a coach clicks it.
        .refine((v) => /^https?:\/\//i.test(v), "Links have to start with http:// or https://")
        .parse(formData.get("url"));
      await db().insert(evidence).values({ ...base, kind: "link", url });
    } else {
      const pathname = z.string().trim().min(1).max(600).parse(formData.get("pathname"));
      if (!inFolder(pathname, folderFor.evidence(row.id))) {
        throw new Error("That file did not upload properly. Try again.");
      }
      await db().insert(evidence).values({
        ...base,
        kind: "file",
        pathname,
        fileName: z.string().trim().max(260).parse(formData.get("fileName") ?? ""),
        contentType: z.string().refine((t) => ALLOWED_TYPES.includes(t), "That kind of file cannot go up here.")
          .parse(formData.get("contentType")),
        size: z.coerce.number().int().min(0).max(MAX_FILE_BYTES).catch(0).parse(formData.get("size")),
      });
    }
    refresh(row);
  });
}

/** Whoever put it up, the project's owner, or staff. */
export async function removeEvidence(evidenceId: string) {
  return attempt(async () => {
    await requireUser();
    const [item] = await db().select().from(evidence).where(eq(evidence.id, evidenceId)).limit(1);
    if (!item) return;
    const { user, row } = await visibleEnrolment(item.enrolmentId);
    if (user.role === "student" && item.userId !== user.id && row.userId !== user.id) {
      throw new Error("Only the person who added that can take it down.");
    }
    // The file first. If that fails the row stays and can be tried again; the
    // other way round leaves a student's photo in the store with no record.
    if (item.kind === "file") await deleteFile(item.pathname);
    await db().delete(evidence).where(eq(evidence.id, item.id));
    refresh(row);
  });
}

// ── The result ──────────────────────────────────────────────────────────────

export async function finishProject(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { row } = await teamEnrolment(enrolmentId);
    assertUnderway(row);

    const indicatorResult = z.string().trim()
      .min(1, "Put in the number you measured, even if it did not move.").max(200)
      .parse(formData.get("indicatorResult"));
    const resultNote = z.string().trim()
      .min(20, "Say a little about what happened.").max(3000)
      .parse(formData.get("resultNote"));
    const reached = String(formData.get("peopleReached") ?? "").trim();
    const peopleReached = reached === "" ? null : z.coerce
      .number({ message: "People reached has to be a number." })
      .int("People reached has to be a whole number.").min(0).max(1_000_000)
      .parse(reached);

    await db().update(enrolments)
      .set({ indicatorResult, resultNote, peopleReached, finishedAt: new Date() })
      .where(eq(enrolments.id, row.id));
    refresh(row);
    revalidatePath("/profile");
  });
}

/** Back to work. The result already written stays, ready to be corrected. */
export async function reopenProject(enrolmentId: string) {
  return attempt(async () => {
    const { row } = await teamEnrolment(enrolmentId);
    if (!row.finishedAt) return;
    await db().update(enrolments)
      .set({ finishedAt: null, showcaseRequestedAt: null, ...OFF_SHOWCASE })
      .where(eq(enrolments.id, row.id));
    refresh(row);
    revalidatePath("/profile");
  });
}

// ── The public showcase ─────────────────────────────────────────────────────

/** The owner asks. Nothing is public until a coach publishes it. */
export async function requestShowcase(enrolmentId: string, formData: FormData) {
  return attempt(async () => {
    const { row } = await ownedEnrolment(enrolmentId);
    if (!row.finishedAt) throw new Error("Finish the project first.");
    const showcaseSummary = z.string().trim()
      .min(30, "Write a few sentences for somebody who has never heard of it.").max(1200)
      .parse(formData.get("summary"));

    await db().update(enrolments).set({
      showcaseSummary,
      showcaseName: formData.get("showName") === "on",
      showcaseRequestedAt: new Date(),
      ...OFF_SHOWCASE,
    }).where(eq(enrolments.id, row.id));
    refresh(row);
  });
}

/** The owner changing their mind, or a coach taking it down. Always allowed. */
export async function removeFromShowcase(enrolmentId: string) {
  return attempt(async () => {
    const { user, row } = await visibleEnrolment(enrolmentId);
    if (user.role === "student" && row.userId !== user.id) {
      throw new Error("Only the person who started this project can do that.");
    }
    await db().update(enrolments)
      .set({ showcaseRequestedAt: null, ...OFF_SHOWCASE })
      .where(eq(enrolments.id, row.id));
    refresh(row);
  });
}

/**
 * `requestedAt` is the request the coach was looking at. If the student has
 * changed the text since, this matches nothing and the coach reads it again.
 */
export async function publishToShowcase(enrolmentId: string, requestedAt: string) {
  return attempt(async () => {
    const coach = await asCoach();
    const [row] = await db().update(enrolments)
      .set({ showcasePublishedAt: new Date(), showcasePublishedByName: displayName(coach) })
      .where(and(
        eq(enrolments.id, enrolmentId),
        eq(enrolments.status, "active"),
        isNotNull(enrolments.finishedAt),
        isNull(enrolments.showcasePublishedAt),
        sql`date_trunc('milliseconds', ${enrolments.showcaseRequestedAt}) = ${new Date(requestedAt).toISOString()}::timestamptz`,
      ))
      .returning();
    if (!row) throw new Error("That has changed since you opened it. Reload and read it again.");
    refresh(row);
  });
}

// ── AI feedback on a draft ──────────────────────────────────────────────────

const DRAFT_KEYS = [
  "problem", "whoAffected", "whatChanges", "deliverable", "skills", "needs", "risk",
  "indicatorName", "indicatorBaseline", "indicatorTarget",
] as const satisfies readonly (keyof Enrolment)[];

export async function requestDraftFeedback(enrolmentId: string) {
  return attempt(async () => {
    if (!aiFeedbackEnabled()) throw new Error("AI feedback is not switched on.");
    const { user, row } = await teamEnrolment(enrolmentId);
    if (row.approvedAt || row.proposalSubmittedAt) {
      throw new Error("Feedback is for drafts. This one is already with a coach.");
    }
    if (row.problem.trim().length < 20) {
      throw new Error("Write and save the problem first, so there is something to read.");
    }

    const [{ n }] = await db()
      .select({ n: sql<number>`cast(count(*) as int)` })
      .from(draftFeedback)
      .where(and(
        eq(draftFeedback.userId, user.id),
        gte(draftFeedback.createdAt, new Date(Date.now() - 86_400_000)),
      ));
    if (n >= DAILY_LIMIT) {
      throw new Error(`That is ${DAILY_LIMIT} in a day. Ask your coach about the next one.`);
    }

    const draft = Object.fromEntries(DRAFT_KEYS.map((k) => [k, row[k]])) as Record<
      (typeof DRAFT_KEYS)[number], string
    >;
    const feedback = await feedbackOn(draft);
    if (!feedback || feedback.questions.length === 0) {
      throw new Error("No feedback came back this time. Send it to your coach instead.");
    }
    await db().insert(draftFeedback).values({ enrolmentId: row.id, userId: user.id, ...feedback });
    refresh(row);
  });
}
