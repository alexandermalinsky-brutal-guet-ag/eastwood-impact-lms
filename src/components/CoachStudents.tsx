"use client";

import Link from "next/link";
import { useState } from "react";

import { ErrorNote } from "@/components/ui";
import { useAction } from "@/components/useAction";
import { setPhase } from "@/lib/actions";
import { SIGNALS } from "@/lib/progress";
import { PROPOSAL_STATES, proposalState } from "@/lib/proposal";
import type { CoachOverview } from "@/lib/queries";

type Phase = CoachOverview["students"][number]["phase"];

const VIEWS = {
  mine: "My students",
  stuck: "Stuck or quiet",
  none: "Not started",
  all: "Everyone",
} as const;

/**
 * One row per student rather than per project, so that somebody with nothing
 * started is on the page at all. "Not started" is everybody's problem: with
 * no project there is no coach whose list they would otherwise be on.
 */
export function CoachStudents({ overview, meId }: { overview: CoachOverview; meId: string }) {
  const { pending, error, run } = useAction();

  const rows = overview.students.map((student) => ({
    student,
    projects: overview.projects.filter((p) => p.team.some((t) => t.userId === student.id)),
  }));
  const live = (r: (typeof rows)[number]) => r.projects.filter((p) => p.status === "active");
  const matches: Record<keyof typeof VIEWS, (r: (typeof rows)[number]) => boolean> = {
    mine: (r) => live(r).some((p) => p.coachId === meId),
    stuck: (r) => live(r).some((p) => p.signal === "stuck" || p.signal === "quiet"),
    none: (r) => live(r).length === 0,
    all: () => true,
  };
  const [view, setView] = useState<keyof typeof VIEWS>(() => (rows.some(matches.mine) ? "mine" : "all"));
  const shown = rows.filter(matches[view]);

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Which students to show">
        {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((key) => (
          <button
            key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
              view === key ? "border-royal-purple bg-royal-purple text-white" : "border-line bg-surface text-muted hover:text-royal-purple"
            }`}
          >
            {VIEWS[key]} <span className="tabular-nums opacity-70">{rows.filter(matches[key]).length}</span>
          </button>
        ))}
      </div>
      <ErrorNote className="mb-4">{error}</ErrorNote>

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="bg-paper text-left text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3 font-bold">Student</th>
              <th className="px-4 py-3 font-bold">Phase</th>
              <th className="px-4 py-3 font-bold">Projects</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={3} className="px-4 py-8 text-center text-muted">Nobody here.</td></tr>
            ) : shown.map(({ student, projects }) => (
              <tr key={student.id} className="border-t border-line align-top">
                <td className="px-4 py-3">
                  <span className="font-semibold text-ink">{student.name ?? student.email}</span>
                  {student.grade ? <span className="block text-xs text-muted">Grade {student.grade}</span> : null}
                </td>
                <td className="px-4 py-3">
                  <select
                    value={student.phase} disabled={pending}
                    aria-label={`Phase for ${student.name ?? student.email}`}
                    onChange={(e) => {
                      const phase = e.target.value as Phase;
                      run(() => setPhase(student.id, phase));
                    }}
                    className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink"
                  >
                    <option value="exploration">Exploration</option>
                    <option value="execution">Execution</option>
                    <option value="legacy">Legacy</option>
                  </select>
                </td>
                <td className="px-4 py-3">
                  {projects.length === 0 ? <span className="text-muted">Nothing started</span> : (
                    <ul className="space-y-2">
                      {projects.map((p) => {
                        const state = PROPOSAL_STATES[proposalState(p)];
                        return (
                          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <Link href={`/projects/${p.projectSlug}`} className="font-semibold text-ink hover:text-royal-purple">
                              {p.ownTitle || p.projectSlug}
                            </Link>
                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${state.text}`}>
                              <span className={`h-2 w-2 rounded-full ${state.dot}`} />{state.label}
                            </span>
                            {p.signal ? (
                              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${SIGNALS[p.signal].chip}`}>
                                {SIGNALS[p.signal].label}
                              </span>
                            ) : null}
                            <span className="text-xs text-muted">{p.coachName || "no coach"}</span>
                            {p.status === "withdrawn" && p.withdrawnReason ? (
                              <span className="w-full text-xs text-muted">{p.withdrawnReason}</span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
