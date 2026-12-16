"use client";

import { useState } from "react";

import { Button, ErrorNote, inputClass, labelClass } from "@/components/ui";
import { useAction } from "@/components/useAction";
import { changeMyPassword, setEmailAlerts } from "@/lib/people-actions";

export function AccountSettings({ emailAlerts }: { emailAlerts: boolean }) {
  const alerts = useAction();
  const password = useAction();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);

  return (
    <div className="card divide-y divide-line">
      <div className="p-5">
        <label className="flex items-start gap-3">
          <input
            type="checkbox" checked={emailAlerts} disabled={alerts.pending} className="mt-1"
            onChange={(e) => { const on = e.target.checked; alerts.run(() => setEmailAlerts(on)); }}
          />
          <span>
            <span className="font-bold text-ink">Email me</span>
            <span className="block text-sm text-muted">
              When a proposal moves, when I am added to a project, and when a week goes by without a check-in.
            </span>
          </span>
        </label>
        <ErrorNote className="mt-3">{alerts.error}</ErrorNote>
      </div>

      <div className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold text-ink">Password</p>
            {done ? <p role="status" className="text-sm font-semibold text-forest-green">Changed. Use the new one next time.</p> : null}
          </div>
          {!open ? <Button variant="secondary" onClick={() => { setOpen(true); setDone(false); }}>Change it</Button> : null}
        </div>
        {open ? (
          <form
            onSubmit={password.submit(changeMyPassword, () => { setOpen(false); setDone(true); })}
            className="mt-3 max-w-sm space-y-3"
          >
            {([
              ["current", "Current password", "current-password"],
              ["next", "New password, at least 10 characters", "new-password"],
              ["again", "New password again", "new-password"],
            ] as const).map(([name, label, autoComplete]) => (
              <div key={name}>
                <label htmlFor={`pw-${name}`} className={labelClass}>{label}</label>
                <input
                  id={`pw-${name}`} name={name} type="password" required autoComplete={autoComplete}
                  className={`${inputClass} mt-1`}
                />
              </div>
            ))}
            <ErrorNote>{password.error}</ErrorNote>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={password.pending}>
                {password.pending ? "Changing…" : "Change password"}
              </Button>
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
