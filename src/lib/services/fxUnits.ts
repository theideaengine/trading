/* Currency units — pure, no I/O.
 *
 * Yahoo quotes London listings in PENCE ("GBp", sometimes "GBX"), not pounds.
 * Treating GBp as GBP overstates a value 100×, so every conversion maps a
 * minor unit to its major currency first. Case matters: "GBp" is pence,
 * "GBP" is pounds — never upper-case a code before this lookup.
 */

const MINOR_UNITS: Record<string, { code: string; toMajor: number }> = {
  GBp: { code: "GBP", toMajor: 0.01 },
  GBX: { code: "GBP", toMajor: 0.01 },
};

/** Major ISO code plus the factor that turns 1 unit into major units. */
export function toMajorCurrency(ccy: string): { code: string; toMajor: number } {
  const trimmed = (ccy || "").trim();
  const minor = MINOR_UNITS[trimmed];
  if (minor) return minor;
  return { code: trimmed.toUpperCase(), toMajor: 1 };
}

export function isMinorUnit(ccy: string): boolean {
  return (ccy || "").trim() in MINOR_UNITS;
}

/** Key of a directed major-currency pair in a rate table. */
export function pairKey(from: string, to: string): string {
  return `${from}:${to}`;
}

export type RateFn = (from: string, to: string) => number | null;

/** A synchronous rate lookup over a pre-fetched MAJOR-currency table
 * (`"USD:EUR" → 0.86`). Handles identity and minor units; returns null when
 * the pair is missing, so callers exclude the amount instead of guessing 1. */
export function makeRateFn(table: Record<string, number>): RateFn {
  return (from, to) => {
    const f = toMajorCurrency(from);
    const t = toMajorCurrency(to);
    const major = f.code === t.code ? 1 : table[pairKey(f.code, t.code)];
    if (typeof major !== "number" || !(major > 0)) return null;
    return (major * f.toMajor) / t.toMajor;
  };
}

/** Every major pair needed to convert `currencies` into each of `targets`. */
export function requiredPairs(
  currencies: Iterable<string>,
  targets: Iterable<string>,
): Array<{ from: string; to: string }> {
  const out = new Map<string, { from: string; to: string }>();
  const targetCodes = [...new Set([...targets].map((t) => toMajorCurrency(t).code))];
  for (const c of currencies) {
    const from = toMajorCurrency(c).code;
    if (!from) continue;
    for (const to of targetCodes) {
      if (!to || to === from) continue;
      out.set(pairKey(from, to), { from, to });
    }
  }
  return [...out.values()];
}
