"use client";

import { useState } from "react";

import { Modal } from "@/components/Modal";
import { Button, ErrorNote, inputClass, labelClass } from "@/components/ui";
import { useAction } from "@/components/useAction";
import { addTeammate, removeTeammate, updateProjectDetails } from "@/lib/project-actions";
import type { TeamMember } from "@/lib/queries";

/** Renaming a project and changing who coaches it. */
export function EditDetails({
  enrolmentId, title, coachId, coachName, coaches,
}: {
  enrolmentId: string;
  title: string;
  coachId: string | null;
  coachName: string;
  coaches: { id: string; name: string | null; email: string }[];
}) {
  const { pending, error, submit } = useAction();
  const [open, setOpen] = useState(false);
  // Somebody archived is still this project's coach until it is changed.
  const gone = coachId && !coaches.some((c) => c.id === coachId);

  return (
    <>
      <button
        type="button" onClick={() => setOpen(true)}
        className="text-sm font-semibold text-royal-purple underline"
      >
        Change name or coach
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Name and coach">
        <form
          onSubmit={submit((fd) => updateProjectDetails(enrolmentId, fd), () => setOpen(false))}
          className="space-y-3"
        >
          <div>
            <label htmlFor="details-title" className={labelClass}>Project name</label>
            <input
              id="details-title" name="title" required minLength={3} maxLength={120}
              defaultValue={title} className={`${inputClass} mt-1`}
            />
          </div>
          <div>
            <label htmlFor="details-coach" className={labelClass}>Coach</label>
            <select id="details-coach" name="coachId" defaultValue={coachId ?? ""} className={`${inputClass} mt-1`}>
              <option value="">Nobody yet</option>
              {gone ? <option value={coachId}>{coachName} (no longer active)</option> : null}
              {coaches.map((c) => <option key={c.id} value={c.id}>{c.name ?? c.email}</option>)}
            </select>
          </div>
          <ErrorNote>{error}</ErrorNote>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function Team({
  enrolmentId, team, meId, canManage,
}: {
  enrolmentId: string;
  team: TeamMember[];
  meId: string;
  /** The person who started it, while it is running. */
  canManage: boolean;
}) {
  const { pending, error, run, submit } = useAction();
  const [adding, setAdding] = useState(false);

  return (
    <section>
      <h2 className="mb-3 text-xl font-bold tracking-tight text-ink">Who is on this</h2>
      <ErrorNote className="mb-3">{error}</ErrorNote>
      <ul className="flex flex-wrap items-center gap-2">
        {team.map((person) => (
          <li
            key={person.userId}
            className="flex items-center gap-2 rounded-full border border-line bg-surface py-1.5 pl-4 pr-2 text-sm"
          >
            <span className="font-semibold text-ink">{person.name ?? person.email}</span>
            {person.owner ? <span className="pr-2 text-xs text-muted">started it</span> : null}
            {!person.owner && (canManage || person.userId === meId) ? (
              <button
                type="button" disabled={pending}
                onClick={() => run(() => removeTeammate(enrolmentId, person.userId))}
                className="rounded-full px-2 py-0.5 text-xs font-bold text-muted hover:text-red-700"
                aria-label={person.userId === meId ? "Leave this project" : `Take ${person.name ?? person.email} off`}
              >
                {person.userId === meId ? "Leave" : "Remove"}
              </button>
            ) : <span className="w-1" />}
          </li>
        ))}
        {canManage && !adding ? (
          <li><Button variant="ghost" onClick={() => setAdding(true)}>Add a teammate</Button></li>
        ) : null}
      </ul>
      {adding ? (
        <form
          onSubmit={submit((fd) => addTeammate(enrolmentId, fd), () => setAdding(false))}
          className="mt-3 flex max-w-lg flex-wrap items-end gap-2"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor="teammate" className={labelClass}>Their school email</label>
            <input id="teammate" name="email" type="email" required autoFocus className={`${inputClass} mt-1`} />
          </div>
          <Button type="submit" variant="primary" disabled={pending}>{pending ? "Adding…" : "Add"}</Button>
          <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          <p className="w-full text-xs text-muted">
            They can edit the proposal, check in and add evidence. Only you can take people off.
          </p>
        </form>
      ) : null}
    </section>
  );
}
