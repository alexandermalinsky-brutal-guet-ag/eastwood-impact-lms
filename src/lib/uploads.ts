import { assertUnderway, asCoach, teamEnrolment } from "@/lib/guards";
import { folderFor, inFolder } from "@/lib/storage";

/**
 * Who may put a file where. Both upload routes ask this, so the one used on a
 * laptop cannot be more generous than the one used in production.
 *
 * `target` is "resource", or the id of the project the evidence is for.
 */
export async function assertMayUpload(target: string, pathname: string) {
  if (target === "resource") {
    await asCoach();
    if (!inFolder(pathname, folderFor.resource())) throw new Error("That is not where files go.");
    return;
  }
  const { row } = await teamEnrolment(target);
  assertUnderway(row);
  if (!inFolder(pathname, folderFor.evidence(row.id))) throw new Error("That is not where files go.");
}
