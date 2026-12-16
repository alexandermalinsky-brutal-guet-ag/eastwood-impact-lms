import { timingSafeEqual } from "node:crypto";

import { emailEnabled, sendEmail } from "@/lib/email";
import { missingCheckIns } from "@/lib/queries";

/**
 * The Friday reminder, called by Vercel on the schedule in vercel.json.
 * Public in the sign-in middleware, because Vercel has no session — so the
 * secret it sends is the whole of the protection, and without one set the
 * route refuses everybody.
 */
export const dynamic = "force-dynamic";

function allowed(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export async function GET(request: Request) {
  if (!allowed(request)) return new Response("Unauthorized", { status: 401 });

  const missing = await missingCheckIns();
  let sent = 0;
  let failed = 0;
  for (const [userId, titles] of missing) {
    try {
      sent += await sendEmail([userId], {
        subject: "Your check-in for this week",
        body: `There is no check-in yet this week for ${titles.map((t) => `"${t}"`).join(" and ")}.\n\nThree lines is enough: what you did, what is next, and what is in the way. "Nothing this week" is an honest answer too.`,
        path: "/dashboard",
      });
    } catch (error) {
      failed += 1;
      console.error("[cron]", error);
    }
  }
  return Response.json(
    { missing: missing.size, sent, failed, email: emailEnabled() ? "on" : "off" },
    { status: failed ? 500 : 200 },
  );
}
