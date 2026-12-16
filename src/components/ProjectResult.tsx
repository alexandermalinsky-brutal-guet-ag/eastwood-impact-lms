"use client";

import Link from "next/link";
import { useState } from "react";

import { Button, ErrorNote, LinkButton, inputClass, labelClass } from "@/components/ui";
import { useAction } from "@/components/useAction";
import type { enrolments } from "@/db/schema";
import { formatDate } from "@/lib/dates";
import {
  finishProject, publishToShowcase, removeFromShowcase, reopenProject, requestShowcase,
} from "@/lib/project-actions";

type Enrolment = typeof enrolments.$inferSelect;

/** Where the number was, where it was meant to go, and where it went. */
export function Measured({ enrolment }: { enrolment: Enrolment }) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink">{enrolment.indicatorName || "The measure"}</p>
      <dl className="mt-2 grid grid-cols-3 gap-3">
        {([
          ["Before", enrolment.indicatorBaseline, "text-muted"],
          ["Target", enrolment.indicatorTarget, "text-ink"],
          ["Measured", enrolment.indicatorResult, "text-forest-green"],
        ] as const).map(([label, value, tone]) => (
          <div key={label} className="rounded-lg bg-paper p-3">
            <dt className={labelClass}>{label}</dt>
            <dd className={`mt-1 break-words text-xl font-bold ${tone}`}>{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ProjectResult({
  enrolment, onTeam, owner, staff,
}: {
  enrolment: Enrolment;
  onTeam: boolean;
  owner: boolean;
  staff: boolean;
}) {
  const { pending, error, run, submit } = useAction();
  const [writing, setWriting] = useState(false);

  if (!enrolment.finishedAt) {
    if (!onTeam) return null;
    return (
      <section className="card p-5">
        <h2 className="text-lg font-bold text-ink">Finish the project</h2>
        <p className="mt-1 text-sm text-muted">
          Measure <b className="text-ink">{enrolment.indicatorName || "your indicator"}</b> again. It
          was {enrolment.indicatorBaseline || "not recorded"}, and you were aiming for{" "}
          {enrolment.indicatorTarget || "no set number"}. Missing the target is a result too.
        </p>
        {writing ? (
          <form
            onSubmit={submit((fd) => finishProject(enrolment.id, fd), () => setWriting(false))}
            className="mt-4 space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="result" className={labelClass}>What you measured</label>
                <input
                  id="result" name="indicatorResult" required maxLength={200}
                  defaultValue={enrolment.indicatorResult} className={`${inputClass} mt-1`}
                />
              </div>
              <div>
                <label htmlFor="reached" className={labelClass}>
                  People reached <span className="font-medium normal-case tracking-normal">— optional</span>
                </label>
                <input
                  id="reached" name="peopleReached" type="number" min={0} inputMode="numeric"
                  defaultValue={enrolment.peopleReached ?? ""} className={`${inputClass} mt-1`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="result-note" className={labelClass}>What happened, and what you would do differently</label>
              <textarea
                id="result-note" name="resultNote" rows={5} required minLength={20} maxLength={3000}
                defaultValue={enrolment.resultNote} className={`${inputClass} mt-1`}
              />
            </div>
            <ErrorNote>{error}</ErrorNote>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Finish it"}</Button>
              <Button variant="ghost" onClick={() => setWriting(false)}>Not yet</Button>
            </div>
          </form>
        ) : (
          <Button variant="secondary" className="mt-3" onClick={() => setWriting(true)}>Add the result</Button>
        )}
      </section>
    );
  }

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">What changed</h2>
          <p className="text-sm text-muted">Finished {formatDate(enrolment.finishedAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`/projects/${enrolment.projectSlug}/report`} variant="secondary">Impact Report</LinkButton>
          {onTeam ? (
            <Button variant="ghost" disabled={pending} onClick={() => run(() => reopenProject(enrolment.id))}>
              Reopen
            </Button>
          ) : null}
        </div>
      </div>
      <Measured enrolment={enrolment} />
      {enrolment.peopleReached !== null ? (
        <p className="text-sm text-ink"><b>{enrolment.peopleReached}</b> people reached</p>
      ) : null}
      <p className="max-w-prose whitespace-pre-line text-sm leading-relaxed text-ink">{enrolment.resultNote}</p>
      <ErrorNote>{error}</ErrorNote>
      {enrolment.status === "active" && (owner || staff) ? (
        <ShowcasePanel enrolment={enrolment} owner={owner} staff={staff} />
      ) : null}
    </section>
  );
}

function ShowcasePanel({ enrolment, owner, staff }: { enrolment: Enrolment; owner: boolean; staff: boolean }) {
  const { pending, error, run, submit } = useAction();
  const [writing, setWriting] = useState(false);
  const published = enrolment.showcasePublishedAt;
  const asked = enrolment.showcaseRequestedAt;
  if (!asked && !owner) return null;

  return (
    <div className="border-t border-line pt-4">
      <h3 className="font-bold text-ink">Public showcase</h3>
      {published ? (
        <p className="mt-1 text-sm text-muted">
          <Link href="/showcase" className="font-semibold text-royal-purple underline">On the public page</Link>,
          published by {enrolment.showcasePublishedByName}.
        </p>
      ) : asked ? (
        <p className="mt-1 text-sm text-muted">Waiting for a coach to read it. Nothing is public yet.</p>
      ) : (
        <p className="mt-1 text-sm text-muted">
          A page anyone can open, without signing in. Only if you want it, and only after a coach agrees.
        </p>
      )}

      {asked && !writing ? (
        <blockquote className="mt-3 rounded-lg bg-paper p-3 text-sm text-ink">
          <p className="whitespace-pre-line">{enrolment.showcaseSummary}</p>
          <p className="mt-2 text-xs text-muted">
            {enrolment.showcaseName ? "Shows the student’s first name." : "No name shown."} The project name and the
            three numbers above are shown too.
          </p>
        </blockquote>
      ) : null}

      {writing ? (
        <form
          onSubmit={submit((fd) => requestShowcase(enrolment.id, fd), () => setWriting(false))}
          className="mt-3 space-y-3"
        >
          <div>
            <label htmlFor="showcase-summary" className={labelClass}>For someone who has never heard of it</label>
            <textarea
              id="showcase-summary" name="summary" rows={4} required minLength={30} maxLength={1200}
              defaultValue={enrolment.showcaseSummary} className={`${inputClass} mt-1`}
            />
            <p className="mt-1 text-xs text-muted">Leave out other people&rsquo;s names. Photos are never shown.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" name="showName" defaultChecked={enrolment.showcaseName} />
            Show my first name
          </label>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Sending…" : "Ask a coach"}</Button>
            <Button variant="ghost" onClick={() => setWriting(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {staff && asked && !published ? (
            <Button
              variant="primary" disabled={pending}
              onClick={() => run(() => publishToShowcase(enrolment.id, asked.toISOString()))}
            >
              Publish it
            </Button>
          ) : null}
          {owner ? (
            <Button variant="secondary" onClick={() => setWriting(true)}>
              {asked ? "Change the text" : "Put it forward"}
            </Button>
          ) : null}
          {asked ? (
            <Button variant="ghost" disabled={pending} onClick={() => run(() => removeFromShowcase(enrolment.id))}>
              {published ? "Take it down" : staff && !owner ? "Not this one" : "Withdraw"}
            </Button>
          ) : null}
        </div>
      )}
      <ErrorNote className="mt-3">{error}</ErrorNote>
    </div>
  );
}
