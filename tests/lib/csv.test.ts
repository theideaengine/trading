import { describe, expect, it } from "vitest";
import { plainText, toCsv } from "@/lib/csv";

describe("exported files", () => {
  it("never let a name or a ticker run as a spreadsheet formula", () => {
    const csv = toCsv(["Portfolio", "Ticker", "Unrealized P&L"], [['=HYPERLINK("http://example.com","x")', "+X", "-12.5"]]);
    expect(csv.split("\n")[1]).toBe(`"'=HYPERLINK(""http://example.com"",""x"")","'+X","-12.5"`);
  });

  it("marks every start of a formula, also behind spaces", () => {
    for (const v of ["=1+1", "+X", "-2+3", "@SUM(A1)", "\tX", "\rX", "  =1"]) expect(plainText(v), JSON.stringify(v)).toBe(`'${v}`);
  });

  it("leaves numbers and ordinary text as they are", () => {
    for (const v of ["-12.5", "0", "1e-7", "BT-A.L", "2031-03-04", "", "Book, one"]) expect(plainText(v)).toBe(v);
  });
});
