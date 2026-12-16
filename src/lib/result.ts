import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";

import type { Failure } from "@/lib/unwrap";

/**
 * How a Server Action says no.
 *
 * Next.js replaces the message of anything thrown out of an action with a
 * generic one in production, so a thrown "A proposal needs a target" reads
 * correctly on a laptop and reaches a real student as nothing useful. The
 * framework's advice is to return expected errors instead of throwing them.
 *
 * Inside an action, throwing is still the clearest way to stop. So actions
 * throw as before, `attempt` turns that into a returned value at the edge,
 * and `unwrap` (its own file, so zod stays out of the browser) turns it back into an Error in the browser, where the
 * components already catch one and show it.
 */
/**
 * Only a plain `throw new Error("…")` was written for a person to read.
 * Database and SDK errors are subclasses, or carry a code, and their messages
 * hold SQL, parameters and hostnames — those are logged, never returned.
 */
function readable(error: unknown): string | null {
  if (error instanceof ZodError) return error.issues[0]?.message ?? null;
  if (
    error instanceof Error &&
    Object.getPrototypeOf(error) === Error.prototype &&
    !("code" in error)
  ) {
    return error.message;
  }
  return null;
}

export async function attempt<T>(work: () => Promise<T>): Promise<T | Failure> {
  try {
    return await work();
  } catch (error) {
    // redirect() and notFound() work by throwing. They are not failures.
    unstable_rethrow(error);
    const message = readable(error);
    if (message) return { failed: message };
    console.error("[action]", error);
    return { failed: "Something went wrong on our side. Try again in a moment." };
  }
}
