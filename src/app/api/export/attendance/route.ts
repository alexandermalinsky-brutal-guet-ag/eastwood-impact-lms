import { schoolDay } from "@/lib/dates";
import { asCoach } from "@/lib/guards";
import { attendanceExport } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * Quoted, and with a leading apostrophe on anything a spreadsheet would run
 * as a formula: notes are typed by hand and the file is opened in Excel.
 */
function cell(value: string | null): string {
  const text = value ?? "";
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

export async function GET() {
  try {
    await asCoach();
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const rows = await attendanceExport();
  const csv = [
    ["Date", "Session", "Student", "Email", "Grade", "Mark", "Note", "Marked by"],
    ...rows.map((r) => [
      r.date, r.session || "Structured work session", r.name, r.email, r.grade, r.status, r.note, r.markedBy,
    ]),
  ].map((line) => line.map(cell).join(",")).join("\r\n");

  // The byte order mark is what makes Excel read accents correctly.
  return new Response(`﻿${csv}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="attendance-${schoolDay()}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
