/**
 * Reading a CSV roster.
 *
 * This is the one implementation, shared by `npm run roster` and the Accounts
 * page. It was CLI-only first; when the import moved into the browser the
 * parser moved here rather than being written a second time, because two
 * readers of the same file format drift apart and then disagree about who is
 * on the roll.
 *
 * Deliberately free of `node:fs`, `node:crypto` and the database: it turns
 * text into rows and complaints, and nothing else decides anything here.
 */

export type Phase = "exploration" | "execution" | "legacy";
export type RosterRole = "student" | "coach" | "admin";

export const PHASES: Phase[] = ["exploration", "execution", "legacy"];
export const ROSTER_ROLES: RosterRole[] = ["student", "coach", "admin"];

/**
 * A roster is a year group, not a database dump. The cap is here so a
 * mis-picked file fails with a sentence instead of a timeout, and it sits far
 * below the 1MB Server Action body limit a browser import has to live within.
 */
export const MAX_ROWS = 1000;
export const MAX_BYTES = 512 * 1024;

export type RosterRow = {
  email: string;
  /**
   * Null means the file does not say — no such column, or a blank cell. That
   * is kept apart from a value on purpose: a new account gets a default, and
   * somebody already here is left alone.
   */
  name: string | null;
  grade: string | null;
  phase: Phase | null;
  role: RosterRole | null;
  /** 1-based line in the original file, so a problem can be pointed at. */
  line: number;
};

export type RosterRead = {
  rows: RosterRow[];
  /** Human sentences, each naming the line it came from. */
  problems: string[];
};

/** Minimal CSV reader: handles quoted fields and embedded commas. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/**
 * Turns CSV text into rows, collecting every problem rather than stopping at
 * the first. An admin fixing a spreadsheet wants the whole list in one pass,
 * not one error per upload.
 *
 * A fatal problem (no header, no email column) comes back in `problems` with
 * no rows, so both callers handle one shape.
 */
export function readRoster(text: string): RosterRead {
  if (text.length > MAX_BYTES) {
    return {
      rows: [],
      problems: [`That file is ${Math.round(text.length / 1024)} KB. The limit is ${MAX_BYTES / 1024} KB.`],
    };
  }

  const table = parseCsv(text);
  if (table.length < 2) {
    return { rows: [], problems: ["The CSV needs a header row and at least one person below it."] };
  }

  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => header.indexOf(n);
  if (col("email") === -1) {
    return {
      rows: [],
      problems: [`No "email" column. The header reads: ${header.join(", ")}`],
    };
  }

  const body = table.slice(1);
  if (body.length > MAX_ROWS) {
    return {
      rows: [],
      problems: [`That file has ${body.length} rows. The limit is ${MAX_ROWS} in one import.`],
    };
  }

  const rows: RosterRow[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();

  body.forEach((cells, i) => {
    const line = i + 2;
    const get = (n: string) => (col(n) === -1 ? "" : (cells[col(n)] ?? "").trim());

    const email = get("email").toLowerCase();
    if (!email.includes("@")) {
      problems.push(`line ${line}: "${email}" is not an email`);
      return;
    }
    if (seen.has(email)) {
      problems.push(`line ${line}: ${email} appears twice in the file`);
      return;
    }
    seen.add(email);

    const rawPhase = get("phase").toLowerCase();
    if (rawPhase && !PHASES.includes(rawPhase as Phase)) {
      problems.push(`line ${line}: phase "${rawPhase}" is not one of ${PHASES.join(", ")}`);
      return;
    }

    const rawRole = get("role").toLowerCase();
    if (rawRole && !ROSTER_ROLES.includes(rawRole as RosterRole)) {
      problems.push(`line ${line}: role "${rawRole}" is not one of ${ROSTER_ROLES.join(", ")}`);
      return;
    }

    rows.push({
      email,
      name: get("name") || null,
      grade: get("grade") || null,
      phase: (rawPhase || null) as Phase | null,
      role: (rawRole || null) as RosterRole | null,
      line,
    });
  });

  return { rows, problems };
}

type Account = { name: string; role: RosterRole; grade: string | null; phase: Phase };

/** Somebody new: whatever the file leaves out gets a default. */
export function newAccount(row: RosterRow): Account {
  return {
    name: row.name ?? row.email.split("@")[0],
    role: row.role ?? "student",
    grade: row.grade,
    phase: row.phase ?? "exploration",
  };
}

/**
 * Somebody already here: only what the file actually says. A roster with just
 * an email and a name must not turn a coach into a student or send a year
 * group back to Exploration.
 *
 * Two things a roster never does. It does not change the role of whoever is
 * importing it, for the same reason the Accounts page will not let you change
 * your own. And it does not bring back somebody archived: that has a Restore
 * button, and a leaver on an old spreadsheet is not a decision.
 */
export function rosterPatch(row: RosterRow, importedBy?: string | null): Partial<Account> {
  return {
    ...(row.name ? { name: row.name } : {}),
    ...(row.grade ? { grade: row.grade } : {}),
    ...(row.phase ? { phase: row.phase } : {}),
    ...(row.role && row.email !== importedBy?.toLowerCase() ? { role: row.role } : {}),
  };
}

/** What an update would alter, in words: "role: coach → student". */
export function describeChanges(
  patch: Partial<Account>,
  current: { name: string | null; role: string; grade: string | null; phase: string },
): string[] {
  return (Object.keys(patch) as (keyof Account)[])
    .filter((key) => patch[key] !== current[key])
    .map((key) => `${key}: ${current[key] ?? "none"} → ${patch[key]}`);
}

/** The header an admin should start from, offered as a download in the UI. */
export const TEMPLATE_CSV = [
  "email,name,grade,phase,role",
  "anna.schmid@eastwood.global,Anna Schmid,10,exploration,student",
  "ben.rossi@eastwood.global,Ben Rossi,12,legacy,student",
  "clara.weber@eastwood.global,Clara Weber,,,coach",
].join("\n");

/**
 * Accounts are written in slices rather than all at once. Hashing a password
 * costs around 80ms by design, so a 300-person year group is roughly half a
 * minute of CPU — past what a serverless function will sit still for. Twenty
 * at a time keeps every call short and gives the page a real progress bar
 * instead of a spinner that might already be dead.
 *
 * This lives here rather than beside the action because a "use server" module
 * may only export async functions.
 */
export const ROSTER_CHUNK = 20;

/**
 * A Server Action's return value is serialised to the client, so these are
 * summaries shaped to what the page renders — never the user rows themselves,
 * and never a password hash.
 */
export type RosterEntry = {
  email: string;
  name: string;
  role: string;
  phase: string;
  grade: string | null;
  /** For somebody already here: what would change. Empty means nothing. */
  changes: string[];
  archived: boolean;
};

export type RosterPreview = {
  problems: string[];
  create: RosterEntry[];
  update: RosterEntry[];
};

export type RosterChunkResult = {
  created: number;
  updated: number;
  credentials: { email: string; name: string; password: string }[];
  done: boolean;
  total: number;
};
