/**
 * Creates student accounts in bulk from a CSV roster.
 *
 *   npm run roster -- --file roster.csv              # dry run: shows what it would do
 *   npm run roster -- --file roster.csv --commit     # actually creates the accounts
 *   npm run roster:prod -- --file roster.csv --commit
 *
 * The CSV needs a header row. Recognised columns (case-insensitive, any order):
 *
 *   email      required
 *   name       optional — falls back to the part before the @
 *   grade      optional — "9".."13", informational only
 *   phase      optional — exploration | execution | legacy (default exploration)
 *   role       optional — student | coach | admin (default student)
 *
 * Passwords are generated, never taken from the file, and written to a
 * gitignored credentials CSV for you to distribute individually. Re-running is
 * safe: an existing email is updated, never duplicated, and its password is
 * left alone unless you pass --reset-existing. For someone already on the
 * platform, a missing column or blank cell leaves that detail as it is, and
 * an archived account stays archived.
 *
 * The file format itself is defined in src/lib/roster.ts, shared with the
 * Accounts page so the two importers cannot disagree about who is on the roll.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { hash } from "bcryptjs";
import { inArray } from "drizzle-orm";

import { db, isDatabaseConfigured } from "../src/db";
import { users } from "../src/db/schema";
import { generatePassword } from "../src/lib/passwords";
import { PHASES, newAccount, readRoster, rosterPatch } from "../src/lib/roster";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  if (!isDatabaseConfigured()) {
    console.error("No DATABASE_URL. Use npm run roster:prod to read .env.prod.local.");
    process.exit(1);
  }

  const file = arg("file");
  if (!file) {
    console.error("Pass a CSV: npm run roster -- --file roster.csv [--commit]");
    process.exit(1);
  }

  const academicYear = arg("year") ?? null;
  const { rows, problems } = readRoster(readFileSync(file, "utf8"));

  if (problems.length) {
    console.error(`\n${problems.length} problem(s) in ${file}:\n`);
    problems.forEach((p) => console.error("  " + p));
    console.error("\nNothing was written. Fix the file and run again.\n");
    process.exit(1);
  }
  if (rows.length === 0) {
    console.error(`\n${file} has a header but nobody under it.\n`);
    process.exit(1);
  }

  // One query rather than one per row, so a 300-student roster is fast.
  const existing = await db()
    .select({ email: users.email })
    .from(users)
    .where(
      inArray(
        users.email,
        rows.map((r) => r.email),
      ),
    );
  const known = new Set(existing.map((e) => e.email));

  const toCreate = rows.filter((r) => !known.has(r.email));
  const toUpdate = rows.filter((r) => known.has(r.email));

  console.log(`\n${file}`);
  console.log(
    `  ${rows.length} row(s): ${toCreate.length} new, ${toUpdate.length} already on the platform`,
  );
  if (academicYear) console.log(`  academic year: ${academicYear}`);
  const byPhase = PHASES.map((p) => `${toCreate.filter((r) => newAccount(r).phase === p).length} ${p}`).join(" · ");
  console.log(`  new accounts by phase: ${byPhase}`);

  if (!flag("commit")) {
    console.log("\nDry run — nothing written. Add --commit to create these accounts.\n");
    rows
      .slice(0, 5)
      .forEach((r) =>
        console.log(
          known.has(r.email)
            ? `    ${r.email}  update: ${Object.entries(rosterPatch(r)).map(([k, v]) => `${k}=${v}`).join(", ") || "nothing to change"}`
            : `    ${r.email}  new: ${Object.values(newAccount(r)).filter(Boolean).join("  ")}`,
        ),
      );
    if (rows.length > 5) console.log(`    … and ${rows.length - 5} more`);
    console.log("");
    return;
  }

  const credentials: string[] = ["email,name,password"];

  for (const row of toCreate) {
    const password = generatePassword();
    await db().insert(users).values({
      email: row.email,
      ...newAccount(row),
      academicYear,
      passwordHash: await hash(password, 10),
    });
    credentials.push(`${row.email},"${newAccount(row).name}",${password}`);
  }

  // Existing people keep their password unless you explicitly ask otherwise —
  // re-importing a roster should never lock the school out mid-term.
  const resetExisting = flag("reset-existing");
  for (const row of toUpdate) {
    const patch: Record<string, unknown> = { ...rosterPatch(row) };
    if (academicYear) patch.academicYear = academicYear;
    if (resetExisting) {
      const password = generatePassword();
      patch.passwordHash = await hash(password, 10);
      credentials.push(`${row.email},"${newAccount(row).name}",${password}`);
    }
    if (Object.keys(patch).length === 0) continue;
    await db().update(users).set(patch).where(inArray(users.email, [row.email]));
  }

  console.log(`\nCreated ${toCreate.length}, updated ${toUpdate.length}.`);

  if (credentials.length > 1) {
    const out = `roster-credentials-${new Date().toISOString().slice(0, 10)}.csv`;
    writeFileSync(out, credentials.join("\n") + "\n");
    console.log(`\nPasswords written to ${out} (${credentials.length - 1} accounts).`);
    console.log("That file is gitignored. Hand each password out individually, then delete it.");
  } else {
    console.log("\nNo new passwords — existing accounts kept theirs.");
  }
  console.log("");
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (/DATABASE_URL|ENOTFOUND|ECONNREFUSED|password authentication|does not exist/i.test(message)) {
      console.error(`\nCould not reach the database.\n\n${message}\n`);
    } else {
      console.error(`\n${message}\n`);
    }
    process.exit(1);
  });
