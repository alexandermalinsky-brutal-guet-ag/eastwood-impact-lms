"use client";

import { useState } from "react";

import { Button, ErrorNote, inputClass } from "@/components/ui";
import { useAction } from "@/components/useAction";
import type { badges } from "@/db/schema";
import { BADGES, badgeOf } from "@/lib/badges";
import { formatLongDate } from "@/lib/dates";
import { claimBadge, decideBadge } from "@/lib/people-actions";

export function MyBadges({ mine }: { mine: (typeof badges.$inferSelect)[] }) {
  const { pending, error, submit } = useAction();
  const [claiming, setClaiming] = useState<string | null>(null);

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {BADGES.map((badge) => {
        const held = mine.find((b) => b.badgeKey === badge.key);
        const waiting = held && !held.awardedAt && !held.returnedComment;
        return (
          <li key={badge.key} className={`card p-4 ${held?.awardedAt ? "!border-forest-green/50 bg-forest-green/5" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-bold text-ink">
                {held?.awardedAt ? <span className="mr-1.5 text-forest-green">✓</span> : null}{badge.name}
              </p>
              {!held?.awardedAt && !waiting && claiming !== badge.key ? (
                <button
                  type="button" onClick={() => setClaiming(badge.key)}
                  aria-label={`Claim ${badge.name}`}
                  className="shrink-0 text-sm font-semibold text-royal-purple underline"
                >
                  {held ? "Try again" : "Claim"}
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-muted">
              {held?.awardedAt
                ? `Awarded by ${held.awardedByName}, ${formatLongDate(held.awardedAt)}`
                : waiting ? "Waiting for a coach to read it." : badge.proof}
            </p>
            {held?.returnedComment ? (
              <p className="mt-2 rounded-lg bg-mustard/10 p-2.5 text-sm text-ink">{held.returnedComment}</p>
            ) : null}
            {claiming === badge.key ? (
              <form onSubmit={submit((fd) => claimBadge(badge.key, fd), () => setClaiming(null))} className="mt-3 space-y-2">
                <textarea
                  name="proof" rows={3} required minLength={20} maxLength={1500} autoFocus
                  aria-label={`Proof for ${badge.name}`} defaultValue={held?.proof} className={inputClass}
                />
                <ErrorNote>{error}</ErrorNote>
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" disabled={pending}>{pending ? "Sending…" : "Send to a coach"}</Button>
                  <Button variant="ghost" onClick={() => setClaiming(null)}>Cancel</Button>
                </div>
              </form>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type Claim = {
  id: string; badgeKey: string; proof: string; claimedAt: Date;
  studentName: string | null; studentEmail: string;
};

export function BadgeClaims({ claims }: { claims: Claim[] }) {
  const { pending, error, run, submit } = useAction();
  const [returning, setReturning] = useState<string | null>(null);
  return (
    <>
      <ErrorNote className="mb-3">{error}</ErrorNote>
      <ul className="space-y-3">
        {claims.map((claim) => (
          <li key={claim.id} className="card p-4">
            <p className="font-bold text-ink">
              {claim.studentName ?? claim.studentEmail}
              <span className="font-normal text-muted"> · {badgeOf(claim.badgeKey)?.name ?? claim.badgeKey}</span>
            </p>
            <p className="mt-1 max-w-prose whitespace-pre-line text-sm text-ink">{claim.proof}</p>
            {returning === claim.id ? (
              <form
                onSubmit={submit((fd) => decideBadge(claim.id, false, fd), () => setReturning(null))}
                className="mt-3 flex flex-wrap gap-2"
              >
                <input
                  name="comment" required maxLength={1000} autoFocus placeholder="What is missing?"
                  aria-label="What is missing" className={`${inputClass} min-w-0 flex-1`}
                />
                <Button type="submit" variant="secondary" disabled={pending}>Send back</Button>
                <Button variant="ghost" onClick={() => setReturning(null)}>Cancel</Button>
              </form>
            ) : (
              <div className="mt-3 flex gap-2">
                <Button variant="primary" disabled={pending} onClick={() => run(() => decideBadge(claim.id, true))}>Award it</Button>
                <Button variant="secondary" onClick={() => setReturning(claim.id)}>Not yet</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
