"use client";

import { upload } from "@vercel/blob/client";

import type { StorageMode } from "@/lib/storage";

export const MAX_BYTES = 25 * 1024 * 1024;

export function readableSize(bytes: number): string {
  if (bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Sends a file up and returns the form fields that describe it. It goes
 * straight from the browser to the store — a Server Action would cap it at
 * 1MB, which is smaller than one phone photo.
 */
export async function uploadFile(
  file: File,
  { mode, folder, target }: { mode: StorageMode; folder: string; target: string },
): Promise<FormData> {
  if (mode === "off") throw new Error("File uploads are not switched on yet.");
  if (file.size > MAX_BYTES) {
    throw new Error(`That file is ${readableSize(file.size)}. The limit is 25 MB.`);
  }
  // A slash in a filename would read as another folder.
  const pathname = folder + (file.name.replace(/[^\w.\- ]+/g, "_").replace(/\.{2,}/g, ".") || "file");

  let stored: string;
  if (mode === "local") {
    const query = new URLSearchParams({ target, pathname });
    const response = await fetch(`/api/upload/local?${query}`, {
      method: "POST", headers: { "Content-Type": file.type }, body: file,
    });
    const answer = (await response.json()) as { pathname?: string; error?: string };
    if (!answer.pathname) throw new Error(answer.error ?? "The upload did not work.");
    stored = answer.pathname;
  } else {
    try {
      const blob = await upload(pathname, file, {
        access: "private", handleUploadUrl: "/api/upload", clientPayload: target,
      });
      stored = blob.pathname;
    } catch (error) {
      // The SDK's own wording is about tokens and stores.
      console.error("[upload]", error);
      throw new Error("The upload did not work. Check it is a photo, PDF or Office file and try again.");
    }
  }

  const fields = new FormData();
  fields.set("pathname", stored);
  fields.set("fileName", file.name);
  fields.set("contentType", file.type);
  fields.set("size", String(file.size));
  return fields;
}
