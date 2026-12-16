"use client";

import { useState } from "react";

import { Button, ErrorNote, inputClass, labelClass } from "@/components/ui";
import { readableSize, uploadFile } from "@/components/uploadFile";
import { useAction } from "@/components/useAction";
import type { evidence } from "@/db/schema";
import { formatDate } from "@/lib/dates";
import { addEvidence, removeEvidence } from "@/lib/project-actions";
import type { StorageMode } from "@/lib/storage";
import { unwrap } from "@/lib/unwrap";

type Item = typeof evidence.$inferSelect;

export function Evidence({
  enrolmentId, items, canAdd, canRemove, meId, storage,
}: {
  enrolmentId: string;
  items: Item[];
  canAdd: boolean;
  /** The owner and staff can take anything down; others only their own. */
  canRemove: boolean;
  meId: string;
  storage: StorageMode;
}) {
  const { pending, error, run, submit } = useAction();
  const [adding, setAdding] = useState<"file" | "link" | null>(null);

  async function add(form: FormData) {
    const details = new FormData();
    details.set("kind", adding!);
    details.set("caption", String(form.get("caption") ?? ""));
    if (adding === "file") {
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0) throw new Error("Choose a file first.");
      const stored = await uploadFile(file, {
        mode: storage, folder: `evidence/${enrolmentId}/`, target: enrolmentId,
      });
      stored.forEach((value, key) => details.set(key, value));
    } else {
      details.set("url", String(form.get("url") ?? ""));
    }
    return unwrap(addEvidence(enrolmentId, details));
  }

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Evidence</h2>
          <p className="mt-0.5 text-sm text-muted">Only the team and coaches can see this.</p>
        </div>
        {canAdd && !adding ? (
          <div className="flex gap-2">
            {storage === "off" ? null : (
              <Button variant="secondary" onClick={() => setAdding("file")}>Add a photo or file</Button>
            )}
            <Button variant="ghost" onClick={() => setAdding("link")}>Add a link</Button>
          </div>
        ) : null}
      </div>
      <ErrorNote className="mb-3">{error}</ErrorNote>

      {adding ? (
        <form
          onSubmit={submit(add, () => setAdding(null))}
          className="card mb-4 space-y-3 p-5"
        >
          <div>
            <label htmlFor="evidence-what" className={labelClass}>{adding === "file" ? "Photo or file" : "Web address"}</label>
            {adding === "file" ? (
              <>
                <input id="evidence-what" name="file" type="file" required className={`${inputClass} mt-1`} />
                <p className="mt-1 text-xs text-muted">
                  Photos, PDFs and Office files, up to 25 MB. Ask people before you photograph them.
                </p>
              </>
            ) : (
              <input id="evidence-what" name="url" type="url" required placeholder="https://" className={`${inputClass} mt-1`} />
            )}
          </div>
          <div>
            <label htmlFor="evidence-caption" className={labelClass}>What does it show?</label>
            <input
              id="evidence-caption" name="caption" required minLength={3} maxLength={300}
              placeholder="43 coats sorted by size on the first evening" className={`${inputClass} mt-1`}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Adding…" : "Add it"}</Button>
            <Button variant="ghost" disabled={pending} onClick={() => setAdding(null)}>Cancel</Button>
          </div>
        </form>
      ) : null}

      {items.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing yet. A photo, a spreadsheet or a message from someone you helped all count.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const href = item.kind === "link" ? item.url : `/api/files/evidence/${item.id}`;
            return (
              <li key={item.id} className="card flex flex-col overflow-hidden">
                {item.contentType.startsWith("image/") ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="block bg-paper">
                    {/* A plain img: next/image would fetch it without the
                        reader's session and be refused. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={href} alt={item.caption} loading="lazy" className="h-40 w-full object-cover" />
                  </a>
                ) : null}
                <div className="flex flex-1 flex-col p-4">
                  <a
                    href={href} target="_blank" rel="noopener noreferrer"
                    className="break-words font-semibold leading-snug text-ink hover:text-royal-purple hover:underline"
                  >
                    {item.caption}
                  </a>
                  <p className="mt-1 break-words text-xs text-muted">
                    {item.kind === "link" ? new URL(item.url).hostname : `${item.fileName} · ${readableSize(item.size)}`}
                  </p>
                  <p className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs text-muted">
                    <span>{item.byName} · {formatDate(item.createdAt)}</span>
                    {canRemove || (canAdd && item.userId === meId) ? (
                      <button
                        type="button" disabled={pending} aria-label={`Remove ${item.caption}`}
                        onClick={() => { if (window.confirm("Remove this for good?")) run(() => removeEvidence(item.id)); }}
                        className="font-bold hover:text-red-700"
                      >
                        Remove
                      </button>
                    ) : null}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
