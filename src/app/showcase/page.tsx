import type { Metadata } from "next";
import Link from "next/link";

import { Logo } from "@/components/Logo";
import { Empty } from "@/components/ui";
import { formatLongDate } from "@/lib/dates";
import { showcase } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Student projects",
  description: "What students at Eastwood Montreux International School changed, and how they measured it.",
};

/**
 * The one page here anybody can read without signing in. Everything on it was
 * put forward by the student and published by a coach. What it may show is
 * decided in `showcase()` in queries.ts; the site-wide "noindex" keeps it out
 * of search engines, so it is reached by a link the school gives out.
 */
export default async function ShowcasePage() {
  const projects = await showcase();
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Link href="/" aria-label="IMPACT home"><Logo /></Link>
      <h1 className="mt-10 text-3xl font-bold tracking-tight text-ink">What our students changed</h1>
      <p className="mt-2 max-w-prose text-muted">
        Each project started with one number and finished by measuring it again.
      </p>

      <div className="mt-8 space-y-5">
        {projects.length === 0 ? (
          <Empty title="Nothing published yet">Finished projects appear here once a student and a coach agree.</Empty>
        ) : projects.map((p) => (
          <article key={p.id} className="card p-6">
            <h2 className="break-words text-xl font-bold text-ink">{p.title}</h2>
            <p className="mt-0.5 text-sm text-muted">
              {p.firstName ? `${p.firstName} · ` : ""}{formatLongDate(p.finishedAt!)}
            </p>
            <p className="mt-3 max-w-prose whitespace-pre-line leading-relaxed text-ink">{p.summary}</p>
            <p className="mt-4 rounded-lg bg-paper p-4 text-sm text-ink">
              <span className="font-semibold">{p.indicatorName || "Measured"}:</span>{" "}
              from {p.baseline || "—"} to <b className="text-forest-green">{p.result}</b>
              {p.target ? <span className="text-muted"> (aiming for {p.target})</span> : null}
            </p>
          </article>
        ))}
      </div>
    </main>
  );
}
