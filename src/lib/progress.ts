/**
 * Which projects need somebody. Read from the check-ins, so a coach does not
 * have to open each project to find the one that has gone quiet.
 */
export type Signal = "stuck" | "quiet" | "ok" | null;

/** A week with nothing written is the point at which somebody should ask. */
export const QUIET_AFTER_DAYS = 7;

export function projectSignal(project: {
  status: "active" | "withdrawn";
  approvedAt: Date | null;
  finishedAt: Date | null;
  lastCheckInAt: Date | null;
  /** Somebody's latest check-in names a blocker and no coach has answered. */
  openBlocker: string;
}, now: Date = new Date()): Signal {
  if (project.status !== "active" || !project.approvedAt || project.finishedAt) return null;
  if (project.openBlocker) return "stuck";
  const last = Math.max(project.approvedAt.getTime(), project.lastCheckInAt?.getTime() ?? 0);
  return now.getTime() - last > QUIET_AFTER_DAYS * 86_400_000 ? "quiet" : "ok";
}

export const SIGNALS: Record<Exclude<Signal, null>, { label: string; chip: string }> = {
  stuck: { label: "Stuck", chip: "bg-red-50 text-red-800" },
  quiet: { label: "Gone quiet", chip: "bg-mustard/15 text-mustard" },
  ok: { label: "On track", chip: "bg-forest-green/10 text-forest-green" },
};
