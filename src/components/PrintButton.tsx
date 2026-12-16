"use client";

import { Button } from "@/components/ui";

/** The browser's own print dialog, which saves a PDF on every device. */
export function PrintButton() {
  return <Button variant="primary" onClick={() => window.print()}>Print or save as PDF</Button>;
}
