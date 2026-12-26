import { describe, expect, it } from "vitest";
import { formatCurrency, formatCurrencyCompact, getCurrencySymbol } from "@/lib/formatCurrency";

describe("getCurrencySymbol", () => {
  it("knows the three main currencies and falls back to the code", () => {
    expect(getCurrencySymbol("usd")).toBe("$");
    expect(getCurrencySymbol("EUR")).toBe("€");
    expect(getCurrencySymbol("GBP")).toBe("£");
    expect(getCurrencySymbol("CHF")).toBe("CHF");
  });
});

describe("formatCurrency", () => {
  it("writes every currency the same way: symbol first, comma for thousands, point for decimals", () => {
    expect(formatCurrency(1234.5, "USD")).toBe("$1,234.50");
    expect(formatCurrency(1234.5, "EUR")).toBe("€1,234.50");
    expect(formatCurrency(1234.5, "GBP")).toBe("£1,234.50");
  });
  it("defaults to euro", () => {
    expect(formatCurrency(10)).toBe("€10.00");
  });
  it("keeps the sign", () => {
    expect(formatCurrency(-12.3, "USD")).toBe("-$12.30");
  });
  it("rounds to the digits asked for", () => {
    expect(formatCurrency(1.005, "USD", 0)).toBe("$1");
    expect(formatCurrency(2.5, "USD", 1)).toBe("$2.5");
  });
  it("falls back to symbol and fixed digits for a code the runtime does not know", () => {
    expect(formatCurrency(5, "ZZZZ")).toBe("ZZZZ5.00");
  });
  it("compact has no decimals", () => {
    expect(formatCurrencyCompact(1234.56, "USD")).toBe("$1,235");
    expect(formatCurrencyCompact(99.4)).toBe("€99");
  });
});
