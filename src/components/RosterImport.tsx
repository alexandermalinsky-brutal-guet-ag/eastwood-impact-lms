"use client";

import { useRef, useState } from "react";

import { Button, buttonClass } from "@/components/ui";
import { importRosterChunk, previewRoster } from "@/lib/actions";
import { unwrap } from "@/lib/unwrap";
import { ROSTER_CHUNK, TEMPLATE_CSV, type RosterPreview } from "@/lib/roster";

type Credential = { email: string; name: string; password: string };

/** Quotes a field only when it needs it, so the file stays readable. */
function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * The passwords, once. Nothing stores them, so this panel is the only chance
 * to get them out — which is why the download is the loud button and dismissing
 * takes a deliberate click.
 */
function Handover({ rows, onDone }: { rows: Credential[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);

  return (
    <div className="mt-5 rounded-[14px] border-2 border-forest-green bg-forest-green/5 p-5">
      <h3 className="font-bold text-ink">
        {rows.length} password{rows.length === 1 ? "" : "s"} to hand out
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
        These are shown once. We store only a hash, so nobody — you included — can look
        them up again. Download the file, distribute each password to its owner, then
        delete the file.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            download(
              `roster-credentials-${new Date().toISOString().slice(0, 10)}.csv`,
              ["email,name,password", ...rows.map((r) => [r.email, r.name, r.password].map(csvCell).join(","))].join("\n") + "\n",
            );
            setSaved(true);
          }}
        >
          Download passwords
        </Button>
        <button
          type="button"
          className={buttonClass("ghost")}
          onClick={() => {
            if (!saved && !confirm("You have not downloaded the passwords. They cannot be recovered — only reset. Dismiss anyway?")) return;
            onDone();
          }}
        >
          Done
        </button>
      </div>

      <div className="mt-4 max-h-52 overflow-y-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.email} className="border-b border-line last:border-0">
                <td className="px-3 py-2 font-semibold text-ink">{r.name}</td>
                <td className="px-3 py-2 text-muted">{r.email}</td>
                <td className="px-3 py-2 font-mono text-xs text-ink">{r.password}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** An import that only refreshed people who were already here. */
function Done({
  created,
  updated,
  onDone,
}: {
  created: number;
  updated: number;
  onDone: () => void;
}) {
  return (
    <div className="mt-5 rounded-[14px] border-2 border-forest-green bg-forest-green/5 p-5">
      <h3 className="font-bold text-ink">
        {updated} account{updated === 1 ? "" : "s"} updated
        {created ? `, ${created} created` : ""}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
        No new passwords — everyone on this roster already had an account and kept
        the password they were given.
      </p>
      <Button className="mt-3" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}

/** "Create 0 accounts" is a lie when there are seven people to refresh. */
function importLabel(create: number, update: number): string {
  const parts: string[] = [];
  if (create) parts.push(`Create ${create}`);
  if (update) parts.push(`${parts.length ? "update" : "Update"} ${update}`);
  return `${parts.join(" · ")} account${create + update === 1 ? "" : "s"}`;
}

export function RosterImport() {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [filename, setFilename] = useState("");
  const [year, setYear] = useState("");
  const [preview, setPreview] = useState<RosterPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<{
    created: number;
    updated: number;
    credentials: Credential[];
  } | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function reset() {
    setOpen(false);
    setCsv("");
    setFilename("");
    setYear("");
    setPreview(null);
    setProgress({ done: 0, total: 0 });
    setResult(null);
    setError("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onFile(file: File) {
    setError("");
    setPreview(null);
    setFilename(file.name);
    const text = await file.text();
    setCsv(text);

    setBusy(true);
    try {
      setPreview(await unwrap(previewRoster(text)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that file.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Walks the file in slices. Each call writes its own rows, so a failure
   * halfway leaves the people before it on the platform — the message says so
   * rather than implying the whole import rolled back.
   */
  async function runImport() {
    if (!preview) return;
    const total = preview.create.length + preview.update.length;

    setBusy(true);
    setError("");
    setProgress({ done: 0, total });

    const collected: Credential[] = [];
    let created = 0;
    let updated = 0;
    let offset = 0;

    try {
      for (;;) {
        const chunk = await unwrap(importRosterChunk(csv, offset, year));
        collected.push(...chunk.credentials);
        created += chunk.created;
        updated += chunk.updated;
        offset += ROSTER_CHUNK;
        setProgress({ done: Math.min(offset, chunk.total), total: chunk.total });
        if (chunk.done) break;
      }
      setResult({ created, updated, credentials: collected });
      setPreview(null);
    } catch (e) {
      // Whatever was written stays written. Say so plainly, and hand over any
      // passwords already generated — they are unrecoverable otherwise.
      if (created || updated) setResult({ created, updated, credentials: collected });
      setError(
        `${e instanceof Error ? e.message : "The import stopped."} ${created + updated} of ${total} were written before it stopped — re-importing the same file is safe and will pick up the rest.`,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className={buttonClass("secondary")} onClick={() => setOpen(true)}>
        Import a roster
      </button>
    );
  }

  return (
    <div className="card mt-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Import a roster</h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
            A CSV with an <code className="font-mono text-xs">email</code> column. Optional:
            name, grade, phase, role. Anyone already on the platform keeps their password,
            and a column you leave out or blank leaves that detail as it is.
          </p>
        </div>
        <button
          type="button"
          className={buttonClass("ghost")}
          onClick={reset}
          disabled={busy}
        >
          Close
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          {error}
        </p>
      ) : null}

      {result ? (
        result.credentials.length ? (
          <Handover rows={result.credentials} onDone={reset} />
        ) : (
          <Done created={result.created} updated={result.updated} onDone={reset} />
        )
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
              }}
              className="text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink hover:file:border-light-purple hover:file:text-royal-purple"
            />
            <button
              type="button"
              className={buttonClass("ghost")}
              onClick={() => download("roster-template.csv", TEMPLATE_CSV + "\n")}
            >
              Download a template
            </button>
          </div>

          {busy && !progress.total ? (
            <p className="mt-4 text-sm text-muted">Reading {filename}…</p>
          ) : null}

          {progress.total ? (
            <div className="mt-4">
              <div className="h-2 w-full overflow-hidden rounded-full bg-line">
                <div
                  className="h-full bg-royal-purple transition-[width] duration-300"
                  style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                />
              </div>
              <p className="mt-2 text-sm text-muted">
                {progress.done} of {progress.total} accounts
              </p>
            </div>
          ) : null}

          {preview ? (
            <div className="mt-5">
              {preview.problems.length ? (
                <div className="rounded-lg border border-red-300 bg-red-50 p-4">
                  <p className="text-sm font-bold text-red-800">
                    {filename} has {preview.problems.length} problem
                    {preview.problems.length === 1 ? "" : "s"}. Nothing has been written.
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-800">
                    {preview.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <>
                  <p className="text-sm text-ink">
                    <strong>{preview.create.length}</strong> new
                    {preview.update.length > 0 ? (
                      <>
                        {" · "}
                        <strong>{preview.update.length}</strong> already on the platform
                        {" "}({preview.update.filter((r) => r.changes.length).length} with something to change)
                      </>
                    ) : null}
                  </p>

                  <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-line">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface text-xs uppercase tracking-wide text-muted">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Name</th>
                          <th className="px-3 py-2 font-semibold">Email</th>
                          <th className="px-3 py-2 font-semibold">Role</th>
                          <th className="px-3 py-2 font-semibold">Phase</th>
                          <th className="px-3 py-2 font-semibold">What happens</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ...preview.create.map((r) => ({ ...r, isNew: true })),
                          ...preview.update.map((r) => ({ ...r, isNew: false })),
                        ].map((r) => (
                          <tr key={r.email} className="border-t border-line">
                            <td className="px-3 py-2 font-semibold text-ink">{r.name}</td>
                            <td className="px-3 py-2 text-muted">{r.email}</td>
                            <td className="px-3 py-2 text-muted">{r.role}</td>
                            <td className="px-3 py-2 text-muted">
                              {r.role === "student" ? r.phase : "—"}
                            </td>
                            <td className="px-3 py-2 text-muted">
                              {r.isNew ? "new account" : r.changes.length ? (
                                r.changes.map((c) => (
                                  <span key={c} className={`block ${c.startsWith("role") ? "font-bold text-red-800" : "text-ink"}`}>{c}</span>
                                ))
                              ) : "no change"}
                              {r.archived ? <span className="block text-xs">stays archived</span> : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <label className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">
                    Academic year <span className="font-normal normal-case">(optional)</span>
                    <input
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      placeholder="2026/27"
                      disabled={busy}
                      className="mt-1 block w-48 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-normal normal-case text-ink"
                    />
                  </label>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button onClick={() => void runImport()} disabled={busy}>
                      {busy
                        ? "Importing…"
                        : importLabel(preview.create.length, preview.update.length)}
                    </Button>
                    <button
                      type="button"
                      className={buttonClass("ghost")}
                      onClick={reset}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
