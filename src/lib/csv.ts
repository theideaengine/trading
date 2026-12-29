/* The CSV files the app exports — pure. */

/** A number as the app writes it, a negative one included: it stays a number. */
const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;
/** How a spreadsheet would start reading a cell as a formula, also behind leading spaces. */
const FORMULA = /^\s*[=+\-@]|^ *[\t\r]/;

/** Text that a spreadsheet would run as a formula gets a leading quote, which makes it plain text. */
export function plainText(value: string): string {
  return !NUMBER.test(value) && FORMULA.test(value) ? `'${value}` : value;
}

export function toCsv(headers: string[], rows: string[][]): string {
  const escape = (v: string) => `"${plainText(String(v ?? "")).replace(/"/g, '""')}"`;
  return [headers.join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
}
