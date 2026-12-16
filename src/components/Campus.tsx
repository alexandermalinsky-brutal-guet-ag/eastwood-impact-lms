"use client";

import { useState } from "react";

import { Button, ErrorNote, inputClass, labelClass } from "@/components/ui";
import { useAction } from "@/components/useAction";
import type { campusPasses } from "@/db/schema";
import { cancelPass, decidePass, leaveCampus, requestPass, returnToCampus } from "@/lib/people-actions";

type Pass = typeof campusPasses.$inferSelect;

/** What a student sees: one thing to press, and what state they are in. */
export function MyCampus({ pass }: { pass: Pass | null }) {
  const { pending, error, run, submit } = useAction();

  if (!pass) {
    return (
      <form onSubmit={submit(requestPass)} className="card max-w-lg space-y-4 p-5">
        <div>
          <label htmlFor="pass-reason" className={labelClass}>Where are you going, and why?</label>
          <input
            id="pass-reason" name="reason" required minLength={3} maxLength={300}
            placeholder="Interview at the shelter on Rue de la Gare" className={`${inputClass} mt-1`}
          />
        </div>
        <div>
          <label htmlFor="pass-back" className={labelClass}>Back by</label>
          <input id="pass-back" name="backBy" type="time" required className={`${inputClass} mt-1 !w-36`} />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" variant="primary" disabled={pending}>{pending ? "Sending…" : "Ask to leave"}</Button>
      </form>
    );
  }

  const out = Boolean(pass.leftAt);
  return (
    <div className="card max-w-lg p-5">
      <p className="text-lg font-bold text-ink">
        {out ? "You are signed out" : pass.status === "approved" ? "You can go" : "Waiting for staff"}
      </p>
      <p className="mt-1 text-sm text-muted">
        {pass.reason} · back by <b className="text-ink">{pass.backBy}</b>
        {pass.decidedByName ? ` · approved by ${pass.decidedByName}` : ""}
      </p>
      {pass.decisionNote ? <p className="mt-2 text-sm text-ink">{pass.decisionNote}</p> : null}
      {!out && pass.status === "requested" ? (
        <p className="mt-2 text-sm font-semibold text-mustard">Do not leave until this says you can go.</p>
      ) : null}
      <ErrorNote className="mt-3">{error}</ErrorNote>
      <div className="mt-4 flex flex-wrap gap-2">
        {out ? (
          <Button variant="primary" disabled={pending} onClick={() => run(() => returnToCampus(pass.id))}>I am back</Button>
        ) : (
          <>
            {pass.status === "approved" ? (
              <Button variant="primary" disabled={pending} onClick={() => run(() => leaveCampus(pass.id))}>I am leaving now</Button>
            ) : null}
            <Button variant="ghost" disabled={pending} onClick={() => run(() => cancelPass(pass.id))}>Cancel</Button>
          </>
        )}
      </div>
    </div>
  );
}

export function DecidePass({ passId }: { passId: string }) {
  const { pending, error, run, submit } = useAction();
  const [declining, setDeclining] = useState(false);
  return (
    <div className="w-full sm:w-auto">
      {declining ? (
        <form onSubmit={submit((fd) => decidePass(passId, false, fd))} className="flex gap-2">
          <input name="note" maxLength={300} autoFocus placeholder="Why not" aria-label="Why not" className={inputClass} />
          <Button type="submit" variant="secondary" disabled={pending}>Decline</Button>
          <Button variant="ghost" onClick={() => setDeclining(false)}>Back</Button>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button variant="primary" disabled={pending} onClick={() => run(() => decidePass(passId, true))}>Approve</Button>
          <Button variant="secondary" onClick={() => setDeclining(true)}>Decline</Button>
        </div>
      )}
      <ErrorNote className="mt-2">{error}</ErrorNote>
    </div>
  );
}

export function MarkBack({ passId }: { passId: string }) {
  const { pending, error, run } = useAction();
  return (
    <div>
      <Button variant="secondary" disabled={pending} onClick={() => run(() => returnToCampus(passId))}>They are back</Button>
      <ErrorNote className="mt-2">{error}</ErrorNote>
    </div>
  );
}
