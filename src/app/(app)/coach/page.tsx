import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { BadgeClaims } from "@/components/Badges";
import { ReplyForm } from "@/components/CheckIns";
import { CoachQueue } from "@/components/CoachQueue";
import { CoachStudents } from "@/components/CoachStudents";
import { Empty, LinkButton, SectionHeading } from "@/components/ui";
import { formatRelative } from "@/lib/dates";
import { badgeClaims, coachOverview, proposalsAwaitingReview, showcaseRequests } from "@/lib/queries";

export const metadata: Metadata = { title: "Coach" };
export const dynamic = "force-dynamic";

/**
 * Coach home. The brief's test: open it once a day and see in one minute who
 * needs you. So it runs from what is blocked on a coach, to who is in
 * trouble, to everybody else.
 */
export default async function CoachPage() {
  const session = await auth();
  if (session!.user.role === "student") redirect("/dashboard");
  const meId = session!.user.id;

  const [proposals, overview, claims, showcases] = await Promise.all([
    proposalsAwaitingReview(), coachOverview(), badgeClaims(), showcaseRequests(),
  ]);
  // Your own students first, then everybody else's.
  const needsYou = overview.projects
    .filter((p) => p.signal === "stuck" || p.signal === "quiet")
    .sort((a, b) =>
      Number(b.coachId === meId) - Number(a.coachId === meId) ||
      Number(b.signal === "stuck") - Number(a.signal === "stuck"));

  return (
    <>
      <SectionHeading
        eyebrow="Coach"
        title={
          proposals.length === 0
            ? "No proposals waiting."
            : `${proposals.length} proposal${proposals.length === 1 ? "" : "s"} waiting on you`
        }
        description="Oldest first. Everything here is blocked until you act on it."
        action={<LinkButton href="/coach/totals" variant="ghost">School totals</LinkButton>}
      />

      <CoachQueue
        meId={meId}
        proposals={proposals.map((p) => ({ ...p, title: p.ownTitle || p.projectSlug }))}
      />

      {needsYou.length > 0 ? (
        <section className="mt-12">
          <h2 className="mb-1 text-xl font-bold tracking-tight text-ink">Stuck or gone quiet</h2>
          <p className="mb-4 text-sm text-muted">Answering a blocker clears it. Quiet means nothing written for a week.</p>
          <ul className="space-y-3">
            {needsYou.map((p) => (
              <li key={p.id} className="card p-4">
                <p className="font-bold text-ink">
                  <Link href={`/projects/${p.projectSlug}`} className="hover:text-royal-purple">{p.ownTitle || p.projectSlug}</Link>
                  <span className="font-normal text-muted">
                    {" · "}{p.team.map((t) => t.name ?? t.email).join(", ")}
                    {p.coachId === meId ? "" : ` · ${p.coachName || "no coach"}`}
                  </span>
                </p>
                {p.blocker ? (
                  <>
                    <p className="mt-1 whitespace-pre-line text-sm text-ink">
                      <b className="text-red-800">Stuck:</b> {p.blocker.text}
                    </p>
                    <ReplyForm checkInId={p.blocker.checkInId} />
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted">
                    <b className="text-mustard">Quiet:</b>{" "}
                    {p.lastCheckInAt
                      ? `last check-in ${formatRelative(p.lastCheckInAt)}`
                      : `approved ${formatRelative(p.approvedAt!)}, no check-in yet`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {showcases.length > 0 ? (
        <section className="mt-12">
          <h2 className="mb-1 text-xl font-bold tracking-tight text-ink">Asking to be on the public page</h2>
          <p className="mb-4 text-sm text-muted">Read it on the project page before you publish it. Anyone can see it afterwards.</p>
          <ul className="space-y-2">
            {showcases.map((s) => (
              <li key={s.enrolmentId} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="text-ink"><b>{s.title}</b> <span className="text-muted">· {s.studentName}</span></p>
                <LinkButton href={`/projects/${s.projectSlug}`} variant="secondary">Read it</LinkButton>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {claims.length > 0 ? (
        <section className="mt-12">
          <h2 className="mb-4 text-xl font-bold tracking-tight text-ink">Badges to decide</h2>
          <BadgeClaims claims={claims} />
        </section>
      ) : null}

      <section className="mt-12">
        <h2 className="mb-4 text-xl font-bold tracking-tight text-ink">Students</h2>
        {overview.students.length === 0 ? (
          <Empty title="No students yet">Once students have accounts they appear here.</Empty>
        ) : (
          <CoachStudents overview={overview} meId={meId} />
        )}
      </section>
    </>
  );
}
