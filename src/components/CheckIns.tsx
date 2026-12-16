"use client";

import { useState } from "react";

import { Button, ErrorNote, inputClass, labelClass } from "@/components/ui";
import { useAction } from "@/components/useAction";
import type { checkIns } from "@/db/schema";
import { formatDueDate } from "@/lib/dates";
import { replyToCheckIn, saveCheckIn } from "@/lib/project-actions";

type CheckIn = typeof checkIns.$inferSelect;

const CONFIDENCE = ["Lost", "Shaky", "Getting there", "Good", "Sure"];

/** Three lines, once a week, written to be done on a phone in two minutes. */
export function CheckInForm({ enrolmentId, mine }: { enrolmentId: string; mine: CheckIn | null }) {
  const { pending, error, submit } = useAction();
  const [editing, setEditing] = useState(!mine);
  const [confidence, setConfidence] = useState(String(mine?.confidence ?? ""));

  if (!editing && mine) {
    return (
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm text-ink">
          <span className="font-bold text-forest-green">✓</span> You have checked in this week.
        </p>
        <Button variant="ghost" onClick={() => setEditing(true)}>Change it</Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit((fd) => saveCheckIn(enrolmentId, fd), () => setEditing(false))}
      className="card space-y-4 p-5"
    >
      <div>
        <p className="font-bold text-ink">This week</p>
        <p className="mt-0.5 text-sm text-muted">Two minutes. A line each is plenty.</p>
      </div>
      {([
        ["did", "What I did", "Interviewed two shelter staff", true],
        ["next", "What is next", "Book the sports hall for the 14th", true],
        ["blocker", "What is blocking me", "Leave empty if nothing is. Your coach sees this first.", false],
      ] as const).map(([key, label, placeholder, required]) => (
        <div key={key}>
          <label htmlFor={`checkin-${key}`} className={labelClass}>{label}</label>
          <textarea
            id={`checkin-${key}`} name={key} rows={2} maxLength={1000} required={required}
            defaultValue={mine?.[key] ?? ""} placeholder={placeholder} className={`${inputClass} mt-1`}
          />
        </div>
      ))}
      <fieldset>
        <legend className={labelClass}>
          How sure are you it will work?{" "}
          <span className="font-medium normal-case tracking-normal">— optional</span>
        </legend>
        <input type="hidden" name="confidence" value={confidence} />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {CONFIDENCE.map((label, i) => {
            const value = String(i + 1);
            const on = confidence === value;
            return (
              <button
                key={label} type="button" aria-pressed={on}
                onClick={() => setConfidence(on ? "" : value)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold ${
                  on ? "border-royal-purple bg-royal-purple text-white" : "border-line bg-surface text-muted"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Check in"}</Button>
        {mine ? <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button> : null}
      </div>
    </form>
  );
}

export function CheckInList({ items, canReply }: { items: CheckIn[]; canReply: boolean }) {
  if (items.length === 0) {
    return <p className="mt-3 text-sm text-muted">No check-ins yet.</p>;
  }
  return (
    <ul className="mt-4 space-y-3">
      {items.map((item) => <CheckInItem key={item.id} item={item} canReply={canReply} />)}
    </ul>
  );
}

function CheckInItem({ item, canReply }: { item: CheckIn; canReply: boolean }) {
  const open = Boolean(item.blocker && !item.coachReply);
  return (
    <li className={`card p-4 ${open ? "!border-red-300" : ""}`}>
      <p className="text-xs text-muted">
        <span className="font-bold text-ink">{item.byName}</span> · week of{" "}
        {formatDueDate(item.weekOf, { day: "numeric", month: "short" })}
        {item.confidence ? ` · ${CONFIDENCE[item.confidence - 1].toLowerCase()}` : ""}
      </p>
      <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
        <div><dt className={labelClass}>Did</dt><dd className="mt-0.5 whitespace-pre-line text-ink">{item.did}</dd></div>
        <div><dt className={labelClass}>Next</dt><dd className="mt-0.5 whitespace-pre-line text-ink">{item.next}</dd></div>
        {item.blocker ? (
          <div>
            <dt className={`${labelClass} ${open ? "!text-red-800" : ""}`}>Blocked by</dt>
            <dd className="mt-0.5 whitespace-pre-line text-ink">{item.blocker}</dd>
          </div>
        ) : null}
      </dl>
      {item.coachReply ? (
        <p className="mt-3 whitespace-pre-line rounded-lg bg-paper p-3 text-sm text-ink">
          <span className="font-bold">{item.repliedByName}:</span> {item.coachReply}
        </p>
      ) : canReply ? <ReplyForm checkInId={item.id} /> : null}
    </li>
  );
}

export function ReplyForm({ checkInId }: { checkInId: string }) {
  const { pending, error, submit } = useAction();
  return (
    <form onSubmit={submit((fd) => replyToCheckIn(checkInId, fd))} className="mt-3 flex flex-wrap gap-2">
      <input
        name="reply" required maxLength={1000} placeholder="Write back" aria-label="Reply to this check-in"
        className={`${inputClass} min-w-0 flex-1`}
      />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Sending…" : "Reply"}</Button>
      <ErrorNote className="w-full">{error}</ErrorNote>
    </form>
  );
}
