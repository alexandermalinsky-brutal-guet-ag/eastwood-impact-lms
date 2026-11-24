import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

import { auth } from "@/auth";

/**
 * Mints the short-lived token the browser uploads with.
 *
 * The file never passes through here. Server Actions cap request bodies at
 * 1MB (and Vercel at 4.5MB whatever we configure), which a slide deck clears
 * without trying, so the browser talks to the blob store directly and this
 * route only says whether it may.
 *
 * That makes this the security boundary, not the dialog: anyone can POST
 * here, so the role check has to happen inside onBeforeGenerateToken rather
 * than in the component that renders the form. The SDK runs that check
 * before it mints anything, so a student gets no token at all.
 *
 * There is deliberately no onUploadCompleted. Registering one makes Vercel
 * call this route back from its own servers with no session cookie, which
 * the sign-in middleware would turn into a redirect — and it would have
 * nothing to do anyway, since the row is written by saveCoachResource once
 * the browser has the URL. The cost is that a coach who uploads and then
 * closes the dialog leaves a blob with no row pointing at it.
 */
export const dynamic = "force-dynamic";

/** What a coach can hand out. Anything executable is deliberately absent. */
const ALLOWED = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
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

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json()) as HandleUploadBody;

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => {
        const session = await auth();
        const user = session?.user;
        // Students read the Resources page; they do not add to it.
        if (!user?.id || user.role === "student") {
          throw new Error("Only coaches can add resources.");
        }
        return {
          allowedContentTypes: ALLOWED,
          maximumSizeInBytes: MAX_BYTES,
          // Two coaches uploading "consent-form.pdf" must not overwrite each
          // other, and a stale link should never silently become a new file.
          addRandomSuffix: true,
        };
      },
    });

    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    return Response.json({ error: message }, { status: 400 });
  }
}
