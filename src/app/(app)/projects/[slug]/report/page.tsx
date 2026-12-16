import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { Logo } from "@/components/Logo";
import { PrintButton } from "@/components/PrintButton";
import { Measured } from "@/components/ProjectResult";
import { formatDueDate, formatLongDate } from "@/lib/dates";
import { PROPOSAL_FIELDS } from "@/lib/handbook";
import { enrolmentBySlug, myEnrolmentFor, projectDetail } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Impact Report" };

/**
 * The finished project on paper. Assembled from what was written along the
 * way — nobody has to write a report at the end, which is the point.
 */
export default async function ReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await auth();
  const user = session!.user;
  const enrolment =
    (await myEnrolmentFor(user.id, slug)) ??
    (user.role !== "student" ? await enrolmentBySlug(slug) : null);
  if (!enrolment) notFound();
  if (!enrolment.finishedAt) redirect(`/projects/${slug}`);

  const { team, checkIns, evidence } = await projectDetail(enrolment);
  const images = evidence.filter((e) => e.contentType.startsWith("image/"));
  const others = evidence.filter((e) => !e.contentType.startsWith("image/"));

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/projects/${slug}`} className="text-sm font-semibold text-muted hover:text-royal-purple">
          ← Back to the project
        </Link>
        <PrintButton />
      </div>

      <article className="mx-auto max-w-3xl space-y-8 text-ink print:max-w-none">
        <header className="border-b border-line pb-6">
          <Logo />
          <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-royal-purple">Impact Report</p>
          <h1 className="mt-1 break-words text-3xl font-bold tracking-tight">{enrolment.ownTitle}</h1>
          <p className="mt-2 text-sm text-muted">
            {team.map((p) => p.name ?? p.email).join(", ")}
            {enrolment.coachName ? ` · coached by ${enrolment.coachName}` : ""}
            {" · "}{formatLongDate(enrolment.approvedAt!)} to {formatLongDate(enrolment.finishedAt)}
          </p>
        </header>

        <section className="break-inside-avoid">
          <h2 className="mb-3 text-xl font-bold">What changed</h2>
          <Measured enrolment={enrolment} />
          {enrolment.peopleReached !== null ? (
            <p className="mt-3 text-sm"><b>{enrolment.peopleReached}</b> people reached</p>
          ) : null}
          <p className="mt-3 whitespace-pre-line leading-relaxed">{enrolment.resultNote}</p>
        </section>

        <section>
          <h2 className="mb-3 text-xl font-bold">What was proposed</h2>
          <dl className="space-y-3">
            {PROPOSAL_FIELDS.filter((f) => enrolment[f.key]).map((f) => (
              <div key={f.key} className="break-inside-avoid">
                <dt className="text-xs font-bold uppercase tracking-wider text-muted">{f.label}</dt>
                <dd className="mt-0.5 whitespace-pre-line text-sm leading-relaxed">{enrolment[f.key]}</dd>
              </div>
            ))}
          </dl>
        </section>

        {checkIns.length > 0 ? (
          <section>
            <h2 className="mb-3 text-xl font-bold">Week by week</h2>
            <ul className="space-y-2 text-sm">
              {[...checkIns].reverse().map((c) => (
                <li key={c.id} className="flex break-inside-avoid gap-4">
                  <span className="w-16 shrink-0 tabular-nums text-muted">
                    {formatDueDate(c.weekOf, { day: "numeric", month: "short" })}
                  </span>
                  <span className="whitespace-pre-line">
                    {team.length > 1 ? <b>{c.byName}: </b> : null}{c.did}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {evidence.length > 0 ? (
          <section>
            <h2 className="mb-3 text-xl font-bold">Evidence</h2>
            <div className="grid grid-cols-2 gap-4">
              {images.map((e) => (
                <figure key={e.id} className="break-inside-avoid">
                  {/* Not lazy: a picture below the fold would print as a gap. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/evidence/${e.id}`} alt={e.caption} className="w-full rounded-lg" />
                  <figcaption className="mt-1 text-xs text-muted">{e.caption}</figcaption>
                </figure>
              ))}
            </div>
            {others.length > 0 ? (
              <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">
                {others.map((e) => (
                  <li key={e.id} className="break-words">
                    {e.caption} <span className="text-muted">({e.kind === "link" ? e.url : e.fileName})</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </article>
    </>
  );
}
