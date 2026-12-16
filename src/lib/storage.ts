import { createReadStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { del, get } from "@vercel/blob";

/**
 * Where files live.
 *
 * Everything is private. Evidence is photographs of students, so nothing here
 * ever has a public address: a file is read back through /api/files, which
 * checks who is asking. The Vercel Blob store has to be created as *private*
 * to match.
 *
 * On a laptop with no store connected, files go to .uploads/ (gitignored) so
 * the feature can be used and tested. In production without a store, uploads
 * are off and the app says so rather than failing on the way up.
 */
export type StorageMode = "blob" | "local" | "off";

export function storageMode(): StorageMode {
  if (process.env.BLOB_READ_WRITE_TOKEN) return "blob";
  return process.env.NODE_ENV === "development" ? "local" : "off";
}

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** What can be put up. Anything executable is deliberately absent. */
export const ALLOWED_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
];

/** Shown in the browser. Everything else is sent as a download. */
export const INLINE_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];

const LOCAL_ROOT = path.join(process.cwd(), ".uploads");

/** Resolves a key inside .uploads, refusing anything that climbs out of it. */
function localPath(pathname: string): string {
  const full = path.resolve(LOCAL_ROOT, pathname);
  if (!full.startsWith(LOCAL_ROOT + path.sep)) throw new Error("That is not a file we hold.");
  return full;
}

export async function writeLocalFile(pathname: string, bytes: Uint8Array) {
  const full = localPath(pathname);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
}

export async function openFile(pathname: string): Promise<ReadableStream | null> {
  if (storageMode() === "blob") {
    const found = await get(pathname, { access: "private" });
    return found?.stream ?? null;
  }
  if (storageMode() === "local") {
    const stream = createReadStream(localPath(pathname));
    const opened = await new Promise<boolean>((resolve) => {
      stream.once("open", () => resolve(true));
      stream.once("error", () => resolve(false));
    });
    return opened ? (Readable.toWeb(stream) as ReadableStream) : null;
  }
  return null;
}

export async function deleteFile(pathname: string) {
  if (storageMode() === "blob") await del(pathname);
  else if (storageMode() === "local") await rm(localPath(pathname), { force: true });
  else throw new Error("File storage is not connected, so this cannot be removed yet.");
}

/**
 * The folder a file belongs in. The browser names the file, so this is what
 * stops a student saving a row that points at somebody else's upload: the
 * token is only issued for this folder, and the row is only accepted from it.
 */
export const folderFor = {
  resource: () => "resources/",
  evidence: (enrolmentId: string) => `evidence/${enrolmentId}/`,
};

export function inFolder(pathname: string, folder: string): boolean {
  return (
    pathname.startsWith(folder) &&
    pathname.length > folder.length &&
    !pathname.slice(folder.length).includes("/") &&
    !pathname.includes("..")
  );
}
