import { describe, expect, it } from "vitest";
import { asBaseCurrency, BASE_CURRENCIES, DEFAULT_BASE_CURRENCY, isBaseCurrency } from "@/lib/currencies";
import { baseCurrencySchema, manualPortfolioSchema, setupSchema } from "@/lib/validation/schemas";
import { money, moneyK } from "@/lib/services/risk/format";

describe("base currencies", () => {
  it("offers dollar, euro and pound, and euro stays the default", () => {
    expect([...BASE_CURRENCIES]).toEqual(["USD", "EUR", "GBP"]);
    expect(DEFAULT_BASE_CURRENCY).toBe("EUR");
  });

  it("recognises only the supported codes", () => {
    expect(isBaseCurrency("GBP")).toBe(true);
    expect(isBaseCurrency("gbp")).toBe(false);
    expect(isBaseCurrency("CHF")).toBe(false);
    expect(isBaseCurrency(undefined)).toBe(false);
  });

  it("falls back to the default for anything else", () => {
    expect(asBaseCurrency("USD")).toBe("USD");
    expect(asBaseCurrency("XYZ")).toBe("EUR");
    expect(asBaseCurrency(null)).toBe("EUR");
  });
});

describe("base currency in the request schemas", () => {
  it("setup takes a currency and defaults to euro", () => {
    expect(setupSchema.parse({ mode: "own", email: "a@b.co", password: "a-long-enough-pw" })).toMatchObject({ baseCurrency: "EUR" });
    expect(setupSchema.parse({ mode: "own", email: "a@b.co", password: "a-long-enough-pw", baseCurrency: "USD" })).toMatchObject({ baseCurrency: "USD" });
    expect(() => setupSchema.parse({ mode: "own", email: "a@b.co", password: "a-long-enough-pw", baseCurrency: "JPY" })).toThrow();
  });

  it("the settings request accepts a supported currency only", () => {
    expect(baseCurrencySchema.parse({ baseCurrency: "GBP" }).baseCurrency).toBe("GBP");
    expect(baseCurrencySchema.safeParse({ baseCurrency: "" }).success).toBe(false);
    expect(baseCurrencySchema.safeParse({}).success).toBe(false);
  });

  it("a new manual portfolio without a currency takes the user's base later, so none is filled in here", () => {
    expect(manualPortfolioSchema.parse({ name: "Main" }).baseCurrency).toBeUndefined();
    expect(manualPortfolioSchema.parse({ name: "Main", baseCurrency: "GBP" }).baseCurrency).toBe("GBP");
  });
});

describe("money formatting in the base currency", () => {
  it("writes whole amounts with the sign of the currency", () => {
    expect(money(12345.6, "EUR")).toBe("€12,346");
    expect(money(12345.6, "USD")).toBe("$12,346");
    expect(money(-1200, "GBP")).toBe("−£1,200");
    expect(money(1200, "GBP", true)).toBe("+£1,200");
    expect(money(0, "USD")).toBe("$0");
    expect(money(null, "USD")).toBe("—");
  });

  it("writes thousands as k", () => {
    expect(moneyK(26_200, "USD")).toBe("$26.2k");
    expect(moneyK(-100_000, "EUR")).toBe("−€100k");
    expect(moneyK(850, "GBP")).toBe("£850");
  });
});
