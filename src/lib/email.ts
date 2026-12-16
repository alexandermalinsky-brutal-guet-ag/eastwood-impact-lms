import { and, eq, inArray } from "drizzle-orm";
import { after } from "next/server";

import { db } from "@/db";
import { users } from "@/db/schema";

/**
 * Email alerts, through Resend. Off until RESEND_API_KEY and EMAIL_FROM are
 * both set: without them every call here logs what it would have sent and
 * returns, and nothing else in the app behaves differently.
 *
 * Plain text only. The messages carry titles and comments typed by students,
 * and text cannot be made to contain markup.
 */
export const emailEnabled = () =>
  Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export function appUrl(path = "/"): string {
  const base =
    process.env.APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3111");
  return new URL(path, base).toString();
}

export type Message = {
  subject: string;
  body: string;
  /** Where in the app the email sends them. */
  path: string;
};

/** Resend takes up to 100 messages in one request. */
const BATCH = 100;

/** Returns how many were sent. People who are archived or opted out are skipped. */
export async function sendEmail(userIds: string[], message: Message): Promise<number> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return 0;

  const people = await db()
    .select({ email: users.email, name: users.name })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.active, true), eq(users.emailAlerts, true)));

  if (!emailEnabled()) {
    console.info(`[email] off — "${message.subject}" would go to ${people.length}`);
    return 0;
  }

  const subject = message.subject.replace(/\s+/g, " ").slice(0, 180);
  const footer = `\n\n—\nIMPACT, Eastwood Montreux\nTurn these emails off: ${appUrl("/profile")}`;

  let sent = 0;
  for (let i = 0; i < people.length; i += BATCH) {
    // One message each, never one message to many: a shared "to" line would
    // hand every student's address to all the others.
    const batch = people.slice(i, i + BATCH).map((p) => ({
      from: process.env.EMAIL_FROM,
      to: [p.email],
      subject,
      text: `Hi ${(p.name ?? "there").split(" ")[0]},\n\n${message.body}\n\n${appUrl(message.path)}${footer}`,
    }));
    const response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Resend answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
    sent += batch.length;
  }
  return sent;
}

/**
 * Sends once the response has gone, so a slow mail provider never holds up an
 * approval — and a broken one never undoes it.
 */
export function notify(userIds: string[] | Promise<string[]>, message: Message) {
  after(async () => {
    try {
      await sendEmail(await userIds, message);
    } catch (error) {
      console.error("[email]", error);
    }
  });
}
