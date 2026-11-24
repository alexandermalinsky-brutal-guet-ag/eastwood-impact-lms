"use client";

import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { removeCoachResource, saveCoachResource } from "@/lib/actions";
import { Modal } from "@/components/Modal";
import { Button, buttonClass } from "@/components/ui";

export type CoachFile = {
  id: string;
  title: string;
  note: string;
  url: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedByName: string;
  /** Formatted on the server — see formatRelative. */
  posted: string;
};

/** 25MB, matching the cap the upload route puts on the token it issues. */
const MAX_BYTES = 25 * 1024 * 1024;

function readableSize(bytes: number): string {
  if (bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A short, plain label for the badge. "PDF" beats the full MIME type. */
function kindOf(file: CoachFile): string {
  const ext = file.fileName.split(".").pop();
  if (ext && ext.length <= 4 && ext !== file.fileName) return ext.toUpperCase();
  if (file.contentType.startsWith("image/")) return "IMAGE";
  return "FILE";
}

/**
 * The files coaches hand out, beside the practices from the workbook.
 *
 * The two halves of this page have different owners: the practices are
 * regenerated from the planning workbook by a script and nobody can add to
 * them from in here, while everything below is uploaded by a coach and only
 * a coach can take it down again.
 */
export function CoachFiles({
  files,
  canManage,
}: {
  files: CoachFile[];
  /** Coaches and admins. Students see the list and nothing else. */
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function close() {
    setOpen(false);
    setTitle("");
    setNote("");
    setChosen(null);
    setError("");
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function submit() {
    if (!chosen) {
      setError("Choose a file first.");
      return;
    }
    if (chosen.size > MAX_BYTES) {
      setError(`That file is ${readableSize(chosen.size)}. The limit is 25 MB.`);
      return;
    }

    setBusy(true);
    setError("");
    try {
      // Straight from the browser to the blob store. It does not pass through
      // a Server Action, which would cap the body at 1MB.
      const blob = await upload(chosen.name, chosen, {
        access: "public",
        handleUploadUrl: "/api/resources/upload",
      });

      const fd = new FormData();
      fd.set("title", title);
      fd.set("note", note);
      fd.set("url", blob.url);
      fd.set("pathname", blob.pathname);
      fd.set("fileName", chosen.name);
      fd.set("contentType", chosen.type);
      fd.set("size", String(chosen.size));

      start(async () => {
        try {
          await saveCoachResource(fd);
          close();
          router.refresh();
        } catch (e) {
          setBusy(false);
          setError(e instanceof Error ? e.message : "That did not work.");
        }
      });
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "The upload did not work.");
    }
  }

  function remove(file: CoachFile) {
    start(async () => {
      setError("");
      try {
        await removeCoachResource(file.id);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "That did not work.");
      }
    });
  }

  const working = busy || pending;

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">From your coaches</h2>
          <p className="mt-1 text-sm text-muted">
            Worksheets, forms and slides handed out for the programme.
          </p>
        </div>
        {canManage ? (
          <Button variant="secondary" onClick={() => { setOpen(true); setError(""); }}>
            Add a file
          </Button>
        ) : null}
      </div>

      {error && !open ? (
        <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          {error}
        </p>
      ) : null}

      {files.length === 0 ? (
        <div className="card border-dashed p-8 text-center">
          <p className="font-semibold text-ink">Nothing here yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            {canManage
              ? "Put up a worksheet, a consent form or a deck and every student will find it here."
              : "Your coaches have not put any files up yet."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {files.map((file) => (
            <li key={file.id} className="card flex flex-col p-5">
              <div className="flex items-center gap-2">
                <span className="rounded bg-deep-blue px-2 py-0.5 text-[0.6rem] font-bold tracking-wider text-white">
                  {kindOf(file)}
                </span>
                {file.size > 0 ? (
                  <span className="text-xs text-muted">{readableSize(file.size)}</span>
                ) : null}
              </div>

              <a
                href={file.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 font-bold leading-snug text-ink hover:text-royal-purple hover:underline"
              >
                {file.title}
              </a>

              {file.note ? (
                <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-muted">{file.note}</p>
              ) : null}

              <p className="mt-auto pt-3 text-xs text-muted">
                {file.uploadedByName || "A coach"} · {file.posted}
              </p>

              {canManage ? (
                <div className="mt-3 border-t border-line pt-3">
                  <button
                    type="button"
                    disabled={working}
                    aria-label={`Remove ${file.title}`}
                    onClick={() => remove(file)}
                    className="rounded-lg px-2.5 py-1 text-xs font-bold text-muted hover:text-red-700"
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Modal open={open} onClose={close} title="Add a file">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-2"
        >
          <p className="text-sm leading-relaxed text-muted">
            It appears on this page for every student, so give it a name they
            would recognise rather than the filename.
          </p>

          <label htmlFor="res-title" className="block pt-1 text-xs font-bold uppercase tracking-wider text-muted">
            Title
          </label>
          <input
            id="res-title" required minLength={3} maxLength={120} autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Interview consent form"
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
          />

          <label htmlFor="res-file" className="block pt-1 text-xs font-bold uppercase tracking-wider text-muted">
            File
          </label>
          <input
            id="res-file" type="file" required ref={fileRef}
            onChange={(e) => {
              const picked = e.target.files?.[0] ?? null;
              setChosen(picked);
              setError("");
              // The filename is a decent first guess at the title.
              if (picked && !title.trim()) {
                setTitle(picked.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
              }
            }}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink file:mr-3 file:rounded file:border-0 file:bg-deep-blue file:px-3 file:py-1 file:text-xs file:font-bold file:text-white"
          />
          <p className="text-xs text-muted">
            PDFs, images, Office documents, text and zip. Up to 25 MB.
            {chosen ? ` Chosen: ${chosen.name} (${readableSize(chosen.size)}).` : ""}
          </p>

          <label htmlFor="res-note" className="block pt-1 text-xs font-bold uppercase tracking-wider text-muted">
            What is it for{" "}
            <span className="font-medium normal-case tracking-normal">— optional</span>
          </label>
          <textarea
            id="res-note" rows={2} maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Use this before you film or photograph anyone outside school."
            className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink"
          />

          {error ? (
            <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" disabled={working} className={buttonClass("primary")}>
              {working ? "Uploading…" : "Add it"}
            </button>
            <button type="button" onClick={close} disabled={working} className={buttonClass("ghost")}>
              Cancel
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
