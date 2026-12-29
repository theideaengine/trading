/** Instrument facts the risk views need that no free feed provides cleanly:
 * which Yahoo symbol carries a usable price history, what kind of instrument
 * it is, the currency of the underlying, and the sleeve proxy used when a line
 * is younger than a metric's window.
 *
 * The registry below is a small example set of widely known large companies
 * and broad index funds. Replace or extend it with the tickers you hold.
 * Tickers that are not listed are treated as USD equities.
 *
 * Pure data + lookups. Approximations are marked `approx` and shown as such. */

export type Kind = "equity" | "fund" | "index" | "crypto" | "future";

export type ProxyKey = "SPX" | "NDX" | "MSCIW" | "GOLD" | "BTC" | "BASE_FLAT" | "USD_CASH";

export interface ProxyDef {
  key: ProxyKey;
  /** Yahoo symbol, or null for synthetic series (cash in the base currency, USD cash). */
  symbol: string | null;
  label: string;
}

export const PROXIES: Record<ProxyKey, ProxyDef> = {
  SPX: { key: "SPX", symbol: "^GSPC", label: "S&P 500" },
  NDX: { key: "NDX", symbol: "^NDX", label: "Nasdaq-100" },
  MSCIW: { key: "MSCIW", symbol: "^990100-USD-STRD", label: "MSCI World" },
  GOLD: { key: "GOLD", symbol: "GC=F", label: "Gold (futures)" },
  BTC: { key: "BTC", symbol: "BTC-USD", label: "Bitcoin" },
  BASE_FLAT: { key: "BASE_FLAT", symbol: null, label: "Cash in the base currency" },
  USD_CASH: { key: "USD_CASH", symbol: null, label: "USD cash" },
};

/** Benchmarks for beta columns. */
export const BENCH_MSCIW = "^990100-USD-STRD";
export const BENCH_SPX = "^GSPC";

/** Quote-currency overrides for symbols whose Yahoo meta carries no currency. */
export const CURRENCY_OVERRIDE: Record<string, string> = {
  "^990100-USD-STRD": "USD",
};

export interface Instrument {
  /** Yahoo symbol used for PRICE HISTORY (may differ from the listed ticker). */
  priceSymbol: string;
  kind: Kind;
  /** Why the price symbol differs from the listed ticker, shown in the UI. */
  aliasNote?: string;
  /** Underlying currency split (sums to 1). "OTHER" = non-USD mix not broken down. */
  underlying: Record<string, number>;
  underlyingApprox?: boolean;
  underlyingNote?: string;
  theme: string;
  /** ETF whose top holdings Yahoo can list. */
  lookthrough?: boolean;
  /** Has company earnings (calendarEvents worth fetching). */
  earnings?: boolean;
  /** Distributing fund (ex-div dates worth fetching). */
  distributes?: boolean;
  /** Proxy override for this line (else the sleeve's proxy). */
  proxy?: ProxyKey;
}

const T_TECH = "Technology";
const T_CONSUMER = "Consumer";
const T_FIN = "Financials";
const T_HEALTH = "Health care";
const T_ENERGY = "Energy";
const T_BROAD = "Broad equity index";
const T_GOLD = "Gold & commodities";
const T_CRYPTO = "Crypto";
const T_BONDS = "Bonds & T-bills";
const T_CASH = "Cash";

const usEq = (theme: string): Instrument => ({
  priceSymbol: "",
  kind: "equity",
  underlying: { USD: 1 },
  theme,
  earnings: true,
});

const usFund = (theme: string, extra: Partial<Instrument> = {}): Instrument => ({
  priceSymbol: "",
  kind: "fund",
  underlying: { USD: 1 },
  theme,
  ...extra,
});

/** Registry keyed by the (upper-case) ticker as it appears in the positions. */
export const REGISTRY: Record<string, Instrument> = {
  AAPL: usEq(T_TECH),
  MSFT: usEq(T_TECH),
  GOOGL: usEq(T_TECH),
  GOOG: usEq(T_TECH),
  META: usEq(T_TECH),
  NVDA: usEq(T_TECH),
  AMZN: usEq(T_CONSUMER),
  TSLA: usEq(T_CONSUMER),
  KO: { ...usEq(T_CONSUMER), distributes: true },
  PG: { ...usEq(T_CONSUMER), distributes: true },
  WMT: usEq(T_CONSUMER),
  JPM: usEq(T_FIN),
  V: usEq(T_FIN),
  "BRK-B": usEq(T_FIN),
  JNJ: { ...usEq(T_HEALTH), distributes: true },
  XOM: usEq(T_ENERGY),
  SPY: usFund(T_BROAD, { lookthrough: true, distributes: true }),
  VTI: usFund(T_BROAD, { lookthrough: true, distributes: true }),
  QQQ: usFund(T_BROAD, { lookthrough: true, distributes: true }),
  VT: usFund(T_BROAD, {
    underlying: { USD: 0.6, OTHER: 0.4 },
    underlyingApprox: true,
    underlyingNote: "FTSE Global All Cap: US is about 60% of the index (approx.)",
    lookthrough: true,
    distributes: true,
  }),
  GLD: usFund(T_GOLD, { underlyingNote: "gold is priced in USD" }),
  BND: usFund(T_BONDS, { distributes: true, proxy: "USD_CASH" }),
  "BTC-USD": { priceSymbol: "", kind: "crypto", underlying: { USD: 1 }, underlyingNote: "crypto trades against USD", theme: T_CRYPTO },
  "ETH-USD": { priceSymbol: "", kind: "crypto", underlying: { USD: 1 }, underlyingNote: "crypto trades against USD", theme: T_CRYPTO },
  "BTC-EUR": { priceSymbol: "", kind: "crypto", underlying: { USD: 1 }, underlyingNote: "crypto trades against USD", theme: T_CRYPTO },
  "ETH-EUR": { priceSymbol: "", kind: "crypto", underlying: { USD: 1 }, underlyingNote: "crypto trades against USD", theme: T_CRYPTO },
  "^GSPC": { priceSymbol: "", kind: "index", underlying: { USD: 1 }, theme: T_BROAD },
  "^NDX": { priceSymbol: "", kind: "index", underlying: { USD: 1 }, theme: T_BROAD },
};

/** CFD / index labels (as typed in manual portfolios) → Yahoo symbol. */
const LABEL_ALIASES: Record<string, string> = {
  "USA TECH 100": "^NDX",
  "US TECH 100": "^NDX",
  "NASDAQ 100": "^NDX",
  "US 500": "^GSPC",
  "USA 500": "^GSPC",
  USA500: "^GSPC",
  "S&P 500": "^GSPC",
  SPX: "^GSPC",
};

/** Normalise a free-text ticker/label to a registry key. "USA 500 (SPX)" → ^GSPC. */
export function canonicalTicker(raw: string): string {
  const up = raw.trim().toUpperCase();
  if (LABEL_ALIASES[up]) return LABEL_ALIASES[up];
  const bare = up.replace(/\s*\(.*\)\s*$/, "").trim();
  if (LABEL_ALIASES[bare]) return LABEL_ALIASES[bare];
  return up;
}

/** Look up (or infer) the instrument for a ticker. Unknown tickers default to
 * a USD equity with no underlying detail. */
export function instrumentFor(ticker: string): Instrument & { known: boolean } {
  const key = canonicalTicker(ticker);
  const hit = REGISTRY[key];
  if (hit) return { ...hit, priceSymbol: hit.priceSymbol || key, known: true };
  const kind: Kind = key.startsWith("^")
    ? "index"
    : /-(USD|EUR)$/.test(key)
      ? "crypto"
      : key.includes("=F")
        ? "future"
        : "equity";
  return {
    priceSymbol: key,
    kind,
    // A plain ticker is a US listing (dollars); one that names another exchange, or a foreign index, is not.
    underlying: /\.[A-Z]{1,4}$|^\^/.test(key) ? { OTHER: 1 } : { USD: 1 },
    underlyingApprox: true,
    theme: "Other",
    earnings: kind === "equity",
    known: false,
  };
}

/** Sleeve name → proxy. Matches the sleeve names below and sensible variants. */
export function proxyForSleeve(sleeve: string): ProxyKey {
  const s = sleeve.toLowerCase();
  if (/compan|stock|equit|tech|growth/.test(s)) return "SPX";
  if (/gold|commod|metal/.test(s)) return "GOLD";
  if (/crypto|bitcoin/.test(s)) return "BTC";
  if (/cash|bond|govt|treasur|money/.test(s)) return "BASE_FLAT";
  return "MSCIW"; // index funds, other
}

/** Yahoo sector of well-known index heavyweights (for the look-through split). */
export const TOP_SECTOR: Record<string, string> = {
  NVDA: "technology", AAPL: "technology", MSFT: "technology", AVGO: "technology",
  TSM: "technology", "2330.TW": "technology", ASML: "technology", ORCL: "technology", CRM: "technology",
  GOOGL: "communication_services", GOOG: "communication_services", META: "communication_services",
  NFLX: "communication_services", AMZN: "consumer_cyclical", TSLA: "consumer_cyclical", HD: "consumer_cyclical",
  JPM: "financial_services", BAC: "financial_services", "HSBA.L": "financial_services", "BRK-B": "financial_services",
  V: "financial_services", MA: "financial_services", WFC: "financial_services",
  XOM: "energy", CVX: "energy", SHEL: "energy",
  JNJ: "healthcare", ABBV: "healthcare", MRK: "healthcare", UNH: "healthcare", LLY: "healthcare", NVO: "healthcare",
  WMT: "consumer_defensive", COST: "consumer_defensive", PG: "consumer_defensive", KO: "consumer_defensive", PEP: "consumer_defensive",
};

/** Proxy for one line: explicit override, cash → flat in the base currency, else the sleeve's. */
export function proxyForLine(ticker: string | null, sleeve: string): ProxyKey {
  if (!ticker) return "BASE_FLAT";
  const inst = instrumentFor(ticker);
  return inst.proxy ?? proxyForSleeve(sleeve);
}

/** The sleeves of the book, in display order. */
export const SLEEVES = {
  companies: "Large companies",
  index: "Index funds",
  gold: "Gold & commodities",
  crypto: "Crypto",
  defensive: "Bonds & cash",
  other: "Other",
} as const;

/** Sleeve for a holding, from its theme. */
export function sleeveForTheme(theme: string): string {
  switch (theme) {
    case T_TECH:
    case T_CONSUMER:
    case T_FIN:
    case T_HEALTH:
    case T_ENERGY:
      return SLEEVES.companies;
    case T_BROAD:
      return SLEEVES.index;
    case T_GOLD:
      return SLEEVES.gold;
    case T_CRYPTO:
      return SLEEVES.crypto;
    case T_BONDS:
    case T_CASH:
      return SLEEVES.defensive;
    default:
      return SLEEVES.other;
  }
}

/** Issuer canonicalisation for ETF look-through (share classes / home listings). */
export const ISSUER_ALIASES: Record<string, { key: string; name: string }> = {
  GOOG: { key: "GOOGL", name: "Alphabet" },
  GOOGL: { key: "GOOGL", name: "Alphabet" },
  "2330.TW": { key: "TSM", name: "TSMC" },
  TSM: { key: "TSM", name: "TSMC" },
  "BRK-B": { key: "BRK-B", name: "Berkshire Hathaway" },
  "BRK.B": { key: "BRK-B", name: "Berkshire Hathaway" },
};

export const THEMES = { T_TECH, T_CONSUMER, T_FIN, T_HEALTH, T_ENERGY, T_BROAD, T_GOLD, T_CRYPTO, T_BONDS, T_CASH };
