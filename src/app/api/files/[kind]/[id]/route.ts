import { eq } from "drizzle-orm";

import { db } from "@/db";
import { coachResources, evidence } from "@/db/schema";
import { requireUser, visibleEnrolment } from "@/lib/guards";
import { INLINE_TYPES, openFile } from "@/lib/storage";

/**
 * The only way to read an uploaded file. Looks the row up by id, checks who
 * is asking, then streams it — the file store's own address never leaves the
 * server. Every refusal is the same 404, so an id cannot be tested for.
 */
export const dynamic = "force-dynamic";

async function find(kind: string, id: string) {
  if (kind === "resource") {
    await requireUser();
    const [row] = await db().select().from(coachResources).where(eq(coachResources.id, id)).limit(1);
    return row ?? null;
  }
  if (kind === "evidence") {
    const [row] = await db().select().from(evidence).where(eq(evidence.id, id)).limit(1);
    if (!row || row.kind !== "file") return null;
    await visibleEnrolment(row.enrolmentId);
    return row;
  }
  return null;
}

export async function GET(_request: Request, ctx: RouteContext<"/api/files/[kind]/[id]">) {
  const { kind, id } = await ctx.params;
  const row = await find(kind, id).catch(() => null);
  const stream = row ? await openFile(row.pathname) : null;
  if (!row || !stream) return new Response("Not found", { status: 404 });

  const inline = INLINE_TYPES.includes(row.contentType);
  return new Response(stream, {
    headers: {
      "Content-Type": inline ? row.contentType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.fileName || "file")}`,
      // The type was declared by whoever uploaded it, so the browser must not
      // be talked into running it as something else.
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
