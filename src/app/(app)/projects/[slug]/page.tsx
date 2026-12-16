import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { auth } from "@/auth";
import { CheckInForm, CheckInList } from "@/components/CheckIns";
import { Evidence } from "@/components/Evidence";
import { ImpactProposal } from "@/components/ImpactProposal";
import { LeaveProject } from "@/components/LeaveProject";
import { EditDetails, Team } from "@/components/ProjectDetails";
import { ProjectResult } from "@/components/ProjectResult";
import { aiFeedbackEnabled } from "@/lib/ai-feedback";
import { weekOf } from "@/lib/dates";
import { PROPOSAL_STATES, proposalState } from "@/lib/proposal";
import { coachList, enrolmentBySlug, myEnrolmentFor, projectDetail } from "@/lib/queries";
import { storageMode } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Project" };

/**
 * One project, in the order it matters today. Before approval that is the
 * proposal; once the work is underway it is this week's check-in, and the
 * proposal moves below as the thing that was agreed.
 */
export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await auth();
  const user = session!.user;
  const staff = user.role !== "student";

  // A coach opening a project from their queue is not on it, so it has to be
  // looked up by slug as well as by person.
  const mineHere = await myEnrolmentFor(user.id, slug);
  const enrolment = mineHere ?? (staff ? await enrolmentBySlug(slug) : null);
  if (!enrolment) notFound();

  const [detail, coaches] = await Promise.all([projectDetail(enrolment), coachList()]);
  const owner = enrolment.userId === user.id;
  const onTeam = Boolean(mineHere);
  const state = PROPOSAL_STATES[proposalState(enrolment)];
  const running = enrolment.status === "active" && !enrolment.finishedAt;
  const underway = running && Boolean(enrolment.approvedAt);
  const thisWeek = detail.checkIns.find((c) => c.userId === user.id && c.weekOf === weekOf()) ?? null;

  const proposal = (
    <ImpactProposal
      // Remounted when the saved text changes hands, so a teammate's form
      // never opens on words that have since been replaced.
      key={enrolment.approvedAt ? "approved" : "open"}
      enrolment={enrolment}
      canEdit={onTeam && running}
      canReview={staff}
      history={detail.history}
      feedback={detail.feedback}
      feedbackEnabled={aiFeedbackEnabled()}
    />
  );

  return (
    <>
      <Link href={staff && !onTeam ? "/coach" : "/dashboard"} className="text-sm font-semibold text-muted hover:text-royal-purple">
        ← Back
      </Link>

      <header className="mt-4 flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-2xl">
          <p className={`mb-2 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${state.text}`}>
            <span className={`h-2 w-2 rounded-full ${state.dot}`} />
            {state.label}
          </p>

          <h1 className="break-words text-3xl font-bold leading-tight tracking-tight text-ink">
            {enrolment.ownTitle || slug}
          </h1>

          {/* The proposal's problem statement supersedes the one-liner written
              on day one, once there is one. */}
          {enrolment.problem || enrolment.ownSummary ? (
            <p className="mt-3 text-base leading-relaxed text-muted">
              {enrolment.problem || enrolment.ownSummary}
            </p>
          ) : null}

          {/* A div, not a p: the dialog inside EditDetails cannot live in one. */}
          <div className="mt-3 text-sm text-muted">
            Coached by{" "}
            <span className="font-semibold text-ink">{enrolment.coachName || "nobody yet"}</span>
            {(owner || staff) && running ? (
              <>
                {" · "}
                <EditDetails
                  enrolmentId={enrolment.id}
                  title={enrolment.ownTitle}
                  coachId={enrolment.coachId}
                  coachName={enrolment.coachName}
                  coaches={coaches}
                />
              </>
            ) : null}
          </div>
        </div>

        {owner && !enrolment.finishedAt ? (
          <LeaveProject
            enrolmentId={enrolment.id}
            status={enrolment.status}
            approved={Boolean(enrolment.approvedAt)}
            withdrawnReason={enrolment.withdrawnReason}
          />
        ) : null}
      </header>

      <div className="mt-8 space-y-10">
        {enrolment.approvedAt ? (
          <>
            {enrolment.finishedAt ? (
              <ProjectResult enrolment={enrolment} onTeam={onTeam} owner={owner} staff={staff} />
            ) : null}

            <section>
              <h2 className="mb-3 text-xl font-bold tracking-tight text-ink">Weekly check-in</h2>
              {underway && onTeam ? (
                <CheckInForm key={thisWeek?.id ?? "new"} enrolmentId={enrolment.id} mine={thisWeek} />
              ) : null}
              <CheckInList items={detail.checkIns} canReply={staff} />
            </section>

            <Evidence
              enrolmentId={enrolment.id}
              items={detail.evidence}
              canAdd={underway && onTeam}
              canRemove={owner || staff}
              meId={user.id}
              storage={storageMode()}
            />

            {underway ? (
              <ProjectResult enrolment={enrolment} onTeam={onTeam} owner={owner} staff={staff} />
            ) : null}
          </>
        ) : null}

        {proposal}

        <Team
          enrolmentId={enrolment.id}
          team={detail.team}
          meId={user.id}
          canManage={owner && running}
        />
      </div>
    </>
  );
}
