import { isMinorUnit } from "./services/fxUnits";

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "\u20AC",
  GBP: "\u00A3",
};

/** One number format for the whole app: 1,234.56, whatever the currency. */
const LOCALE = "en-US";

/**
 * Get the symbol for a currency code.
 */
export function getCurrencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency.toUpperCase()] || currency;
}

/**
 * Format an amount with the appropriate currency symbol and locale.
 */
export function formatCurrency(
  amount: number,
  currency: string = "EUR",
  maximumFractionDigits: number = 2,
): string {
  const code = currency.toUpperCase();
  try {
    return amount.toLocaleString(LOCALE, {
      style: "currency",
      currency: code,
      maximumFractionDigits,
    });
  } catch {
    // Fallback for unsupported currencies
    const symbol = getCurrencySymbol(code);
    return `${symbol}${amount.toFixed(maximumFractionDigits)}`;
  }
}

/**
 * Format amount with no decimal places (for summary cards).
 */
export function formatCurrencyCompact(
  amount: number,
  currency: string = "EUR",
): string {
  return formatCurrency(amount, currency, 0);
}

/**
 * A per-share amount in the currency the share trades in. Pence ("GBp", "GBX") stay pence: shown as pounds they would
 * read 100 times too high. Without a known currency the number has no sign rather than a wrong one.
 */
export function formatPrice(amount: number, currency?: string | null, digits: number = 2): string {
  const plain = amount.toLocaleString(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (!currency) return plain;
  if (isMinorUnit(currency)) return `${plain}p`;
  return formatCurrency(amount, currency, digits);
}
