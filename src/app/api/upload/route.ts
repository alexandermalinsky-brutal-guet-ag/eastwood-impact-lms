import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

import { ALLOWED_TYPES, MAX_FILE_BYTES } from "@/lib/storage";
import { assertMayUpload } from "@/lib/uploads";

/**
 * Mints the short-lived token the browser uploads with.
 *
 * The file never passes through here. Server Actions cap request bodies at
 * 1MB (and Vercel at 4.5MB whatever we configure), which a slide deck or a
 * phone photo clears without trying, so the browser talks to the blob store
 * directly and this route only says whether it may, and into which folder.
 *
 * That makes this the security boundary, not the form: anyone can POST here.
 * The SDK runs onBeforeGenerateToken before it mints anything.
 *
 * There is deliberately no onUploadCompleted. Registering one makes Vercel
 * call this route back from its own servers with no session cookie, which the
 * sign-in middleware would turn into a redirect. The cost is that somebody
 * who uploads and closes the page leaves a file with no row pointing at it.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const result = await handleUpload({
      body: (await request.json()) as HandleUploadBody,
      request,
      onBeforeGenerateToken: async (pathname, target) => {
        await assertMayUpload(target ?? "", pathname);
        return {
          allowedContentTypes: ALLOWED_TYPES,
          maximumSizeInBytes: MAX_FILE_BYTES,
          // Two people uploading "photo.jpg" must not overwrite each other.
          addRandomSuffix: true,
        };
      },
    });
    return Response.json(result);
  } catch (error) {
    console.error("[upload]", error);
    return Response.json({ error: "That upload was not allowed." }, { status: 400 });
  }
}
