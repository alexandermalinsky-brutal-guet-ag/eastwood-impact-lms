import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { Empty, SectionHeading } from "@/components/ui";
import { BADGES } from "@/lib/badges";
import { schoolTotals } from "@/lib/queries";

export const metadata: Metadata = { title: "School totals" };
export const dynamic = "force-dynamic";

export default async function TotalsPage() {
  const session = await auth();
  if (session!.user.role === "student") redirect("/dashboard");
  const totals = await schoolTotals();

  return (
    <>
      <Link href="/coach" className="text-sm font-semibold text-muted hover:text-royal-purple">← Coach</Link>
      <div className="mt-4">
        <SectionHeading
          eyebrow="School totals" title="The programme so far"
          description="Counted from what is on the platform. Nothing here is estimated."
        />
      </div>
      {!totals ? <Empty title="The totals could not be read">Try again in a moment.</Empty> : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {([
              ["Students on a project", `${totals.people.onProject} of ${totals.people.students}`],
              ["Projects underway", totals.projects.underway],
              ["Projects finished", totals.projects.finished],
              ["People reached", totals.projects.reached],
              ["Projects started", totals.projects.started],
              ["Withdrawn", totals.projects.withdrawn],
              ["Check-ins written", totals.checkIns],
              ["Pieces of evidence", totals.evidence],
            ] as const).map(([label, value]) => (
              <div key={label} className="card p-4">
                <dt className="text-xs font-bold uppercase tracking-wider text-muted">{label}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted">
            People reached is the students&rsquo; own count, from {totals.projects.counted} of{" "}
            {totals.projects.finished} finished projects. Two projects that helped the same person count them twice.
          </p>

          <h2 className="mb-3 mt-10 text-xl font-bold tracking-tight text-ink">Badges awarded</h2>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {BADGES.map((b) => (
              <li key={b.key} className="flex justify-between border-b border-line py-2 text-sm">
                <span className="text-ink">{b.name}</span>
                <b className="tabular-nums text-ink">{totals.badges.find((t) => t.key === b.key)?.n ?? 0}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
