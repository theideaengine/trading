/** The currencies a user can report in. Pure, so client and server code can both import it. */
export const BASE_CURRENCIES = ["USD", "EUR", "GBP"] as const;
export type BaseCurrency = (typeof BASE_CURRENCIES)[number];

/** What every existing installation reported in before the choice existed. */
export const DEFAULT_BASE_CURRENCY: BaseCurrency = "EUR";

export const BASE_CURRENCY_NAMES: Record<BaseCurrency, string> = {
  USD: "US dollar (USD)",
  EUR: "Euro (EUR)",
  GBP: "Pound sterling (GBP)",
};

export function isBaseCurrency(value: unknown): value is BaseCurrency {
  return typeof value === "string" && (BASE_CURRENCIES as readonly string[]).includes(value);
}

/** The code if it is a supported base currency, otherwise the default. */
export function asBaseCurrency(value: unknown): BaseCurrency {
  return isBaseCurrency(value) ? value : DEFAULT_BASE_CURRENCY;
}
