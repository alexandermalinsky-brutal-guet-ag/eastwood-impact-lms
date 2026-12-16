import type { Metadata } from "next";

import { auth } from "@/auth";
import { DecidePass, MarkBack, MyCampus } from "@/components/Campus";
import { Empty, SectionHeading } from "@/components/ui";
import { formatDueDate, schoolDay, schoolTime } from "@/lib/dates";
import { campusToday, myPasses } from "@/lib/queries";

export const metadata: Metadata = { title: "Campus" };
export const dynamic = "force-dynamic";

const day = (value: string) => formatDueDate(value, { weekday: "short", day: "numeric", month: "short" });

export default async function CampusPage() {
  const session = await auth();
  const user = session!.user;
  const today = schoolDay();

  if (user.role === "student") {
    const passes = await myPasses(user.id);
    const open = passes.find((p) =>
      !p.returnedAt && (p.leftAt || (p.day === today && (p.status === "requested" || p.status === "approved"))),
    ) ?? null;
    const declined = !open && passes[0]?.day === today && passes[0].status === "declined" ? passes[0] : null;
    return (
      <>
        <SectionHeading
          eyebrow="Campus" title="Leaving during the day"
          description="Ask, wait for a yes, then say when you leave and when you are back."
        />
        {declined ? (
          <p className="mb-4 max-w-lg rounded-lg border border-mustard/50 bg-mustard/10 px-4 py-3 text-sm text-ink">
            <b>{declined.decidedByName} said no to &ldquo;{declined.reason}&rdquo;.</b>{" "}
            {declined.decisionNote || "Talk to them if you still need to go."}
          </p>
        ) : null}
        <MyCampus pass={open} />
      </>
    );
  }

  const passes = await campusToday();
  const now = schoolTime();
  const out = passes.filter((p) => p.leftAt && !p.returnedAt);
  const waiting = passes.filter((p) => p.status === "requested" && p.day === today);
  const rest = passes.filter((p) => p.day === today && !out.includes(p) && !waiting.includes(p) && p.status !== "cancelled");
  const who = (p: (typeof passes)[number]) => `${p.studentName ?? p.studentEmail}${p.grade ? `, grade ${p.grade}` : ""}`;

  return (
    <>
      <SectionHeading
        eyebrow="Campus"
        title={out.length === 0 ? "Nobody is signed out" : `${out.length} off campus now`}
        description={`As of ${now}. This shows who signed out here, not who is actually in the building. Reload for the latest.`}
      />

      <section className="space-y-2">
        {out.map((p) => {
          const late = p.day < today || p.backBy < now;
          return (
            <div key={p.id} className={`card flex flex-wrap items-center justify-between gap-3 p-4 ${late ? "!border-red-300 !bg-red-50" : ""}`}>
              <div className="min-w-0">
                <p className="font-bold text-ink">{who(p)}</p>
                <p className="text-sm text-muted">
                  {p.reason} · left {schoolTime(p.leftAt!)} ·{" "}
                  <b className={late ? "text-red-800" : "text-ink"}>
                    {late ? "was due back" : "back by"} {p.day < today ? `${day(p.day)}, ` : ""}{p.backBy}
                  </b>
                </p>
              </div>
              <MarkBack passId={p.id} />
            </div>
          );
        })}
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-xl font-bold tracking-tight text-ink">Asking to leave</h2>
        {waiting.length === 0 ? <Empty title="No requests" /> : (
          <div className="space-y-2">
            {waiting.map((p) => (
              <div key={p.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-bold text-ink">{who(p)}</p>
                  <p className="text-sm text-muted">{p.reason} · back by <b className="text-ink">{p.backBy}</b></p>
                </div>
                <DecidePass passId={p.id} />
              </div>
            ))}
          </div>
        )}
      </section>

      {rest.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-3 text-xl font-bold tracking-tight text-ink">Earlier today</h2>
          <ul className="space-y-1.5 text-sm">
            {rest.map((p) => (
              <li key={p.id} className="text-muted">
                <b className="text-ink">{who(p)}</b> ·{" "}
                {p.returnedAt
                  ? `out ${schoolTime(p.leftAt!)} to ${schoolTime(p.returnedAt)}`
                  : p.status === "approved" ? `approved by ${p.decidedByName}, not left yet` : `declined by ${p.decidedByName}`}
                {" · "}{p.reason}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
