import { randomUUID } from "node:crypto";

import { ALLOWED_TYPES, MAX_FILE_BYTES, storageMode, writeLocalFile } from "@/lib/storage";
import { assertMayUpload } from "@/lib/uploads";

/**
 * Uploads on a laptop with no Blob store: the file goes to .uploads/. Same
 * permission check and same limits as the real route. It does not exist in
 * production, where storageMode() is never "local".
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (storageMode() !== "local") return new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  const type = request.headers.get("content-type") ?? "";
  try {
    const pathname = params.get("pathname") ?? "";
    await assertMayUpload(params.get("target") ?? "", pathname);
    if (!ALLOWED_TYPES.includes(type)) throw new Error("That kind of file cannot go up here.");
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error("The limit is 25 MB.");

    const dot = pathname.lastIndexOf(".");
    const unique = dot > pathname.lastIndexOf("/")
      ? `${pathname.slice(0, dot)}-${randomUUID()}${pathname.slice(dot)}`
      : `${pathname}-${randomUUID()}`;
    await writeLocalFile(unique, bytes);
    return Response.json({ pathname: unique });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The upload did not work.";
    return Response.json({ error: message }, { status: 400 });
  }
}
