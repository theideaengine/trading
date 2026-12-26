import path from "node:path";

/** Where journal screenshots are kept: JOURNAL_DIR, or data/journal (a volume in the container). Never under public/. */
export function journalDir(): string {
  return process.env.JOURNAL_DIR || path.join(process.cwd(), "data", "journal");
}
