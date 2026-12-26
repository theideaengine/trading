import { z } from "zod";
import { BASE_CURRENCIES, DEFAULT_BASE_CURRENCY } from "../currencies";

export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

/** First start (POST /api/setup): the demo, or your own login. */
export const setupSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("demo") }),
  z.object({
    mode: z.literal("own"),
    email: z.string().trim().email("Enter an email address"),
    password: z.string().min(12, "The password needs at least 12 characters").max(200),
    baseCurrency: z.enum(BASE_CURRENCIES, "Choose USD, EUR or GBP").default(DEFAULT_BASE_CURRENCY),
  }),
]);

export const tickerSchema = z
  .string()
  .min(1)
  .max(10)
  .regex(/^[A-Z0-9.]+$/, "Invalid ticker format");

/** URL-param tickers: Yahoo-style symbols incl. indices (^NDX), classes (BRK-B) and FX (EURUSD=X).
 * Refuses anything that could smuggle extra query params into a keyed upstream read. */
export const tickerParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(15)
  .regex(/^[A-Za-z0-9.^=-]+$/, "Invalid ticker format");

export const screenerFiltersSchema = z.object({
  minMarketCap: z.number().optional(),
  maxMarketCap: z.number().optional(),
  minPE: z.number().optional(),
  maxPE: z.number().optional(),
  minDividendYield: z.number().optional(),
  maxDividendYield: z.number().optional(),
  sector: z.string().optional(),
  country: z.string().optional(),
  limit: z.number().min(1).max(100).default(50),
  offset: z.number().min(0).default(0),
});

export const watchlistSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
});

export const watchlistItemSchema = z.object({
  ticker: tickerSchema,
  notes: z.string().max(500).optional(),
  targetPrice: z.number().positive().optional(),
});

export const aiChatSchema = z.object({
  message: z.string().min(1).max(2000),
  chatId: z.string().uuid().nullish(),
  ticker: z.string().nullish(),
  persona: z.enum(["buffett", "lynch", "graham", "munger", "marks"]).nullish(),
});

export const SIGNAL_SOURCES = [
  "watchlist",
  "portfolio",
  "all",
  "market",
  "custom",
] as const;

export const scanSignalsSchema = z
  .object({
    source: z.enum(SIGNAL_SOURCES).default("all"),
    tickers: z.array(tickerSchema).max(50).optional(),
  })
  .refine(
    (v) => v.source !== "custom" || (v.tickers && v.tickers.length > 0),
    { message: "Provide at least one ticker for a custom scan", path: ["tickers"] },
  );

export const ALERT_CONDITIONS = [
  "PRICE_ABOVE",
  "PRICE_BELOW",
  "PCT_CHANGE_UP",
  "PCT_CHANGE_DOWN",
  "PORTFOLIO_VALUE_ABOVE",
  "PORTFOLIO_VALUE_BELOW",
  // threshold = days: fires when the next earnings date is 0..threshold calendar days away.
  "EARNINGS_IN_DAYS",
] as const;

export const createAlertSchema = z
  .object({
    ticker: tickerSchema,
    condition: z.enum(ALERT_CONDITIONS),
    threshold: z.number().positive("Threshold must be positive"),
    cooldownMinutes: z.number().int().min(1).max(1440).optional(),
    notifyTelegram: z.boolean().optional(),
    notifyInApp: z.boolean().optional(),
    notes: z.string().max(500).optional(),
  })
  .refine(
    (v) =>
      v.condition !== "EARNINGS_IN_DAYS" ||
      (Number.isInteger(v.threshold) && v.threshold <= 60),
    { message: "Earnings alert: whole days, 1-60", path: ["threshold"] },
  );

export const updateAlertSchema = z.object({
  threshold: z.number().positive("Threshold must be positive").optional(),
  isActive: z.boolean().optional(),
  cooldownMinutes: z.number().int().min(1).max(1440).optional(),
  notes: z.string().max(500).nullish(),
});

export const ANALYTICS_PERIODS = [
  "1mo",
  "3mo",
  "6mo",
  "1y",
  "2y",
  "5y",
] as const;

export const riskMetricsSchema = z.object({
  tickers: z.array(tickerSchema).min(1).max(20),
  period: z.enum(ANALYTICS_PERIODS).default("1y"),
  riskFree: z.number().min(0).max(0.2).default(0.04),
});

export const optimizationSchema = z.object({
  tickers: z.array(tickerSchema).min(2).max(20),
  period: z.enum(ANALYTICS_PERIODS).default("2y"),
  riskFree: z.number().min(0).max(0.2).default(0.04),
});

export const dcfSchema = z.object({
  ticker: tickerSchema,
  growthRate: z.number().min(-0.2).max(0.5).optional(),
  terminalGrowth: z.number().min(0).max(0.1).optional(),
  discountRate: z.number().min(0.01).max(0.5).optional(),
  projectionYears: z.number().int().min(1).max(20).optional(),
});

export const PERSONAS = [
  "buffett",
  "lynch",
  "graham",
  "munger",
  "marks",
] as const;

export const personaPanelSchema = z.object({
  ticker: tickerSchema,
});

// ── Momentum scanner (full-market: stocks + crypto) ──────────────────────────
export const ASSET_CLASSES = ["stock", "crypto", "all"] as const;
export const SCANNER_SCREENS = [
  "top_gainers",
  "top_losers",
  "unusual_volume",
  "most_active",
  "gap_up",
  "near_high",
] as const;

export const scannerFilterSchema = z.object({
  minPrice: z.number().nonnegative().optional(),
  maxPrice: z.number().positive().optional(),
  minAbsChangePct: z.number().min(0).max(100).optional(),
  minChangePct: z.number().min(-100).max(100).optional(),
  maxChangePct: z.number().min(-100).max(100).optional(),
  minRvol: z.number().min(0).max(1000).optional(),
  minDollarVolume: z.number().nonnegative().optional(),
});

export const scanRequestSchema = z.object({
  assetClass: z.enum(ASSET_CLASSES).default("stock"),
  screen: z.enum(SCANNER_SCREENS).default("top_gainers"),
  filters: scannerFilterSchema.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

// ── AI debate scoring ────────────────────────────────────────────────────────
export const aiScoreSchema = z.object({
  symbol: z.string().min(1).max(20).regex(/^[A-Za-z0-9.\-]+$/, "Invalid symbol"),
  assetClass: z.enum(["stock", "crypto"]).default("stock"),
  name: z.string().max(120).optional(),
  price: z.number().optional(),
  changePercent: z.number().optional(),
  rvol: z.number().nullable().optional(),
});

export const SUPPORTED_CURRENCIES = BASE_CURRENCIES;

/** PUT /api/settings: the currency of every total. */
export const baseCurrencySchema = z.object({
  baseCurrency: z.enum(BASE_CURRENCIES, "Choose USD, EUR or GBP"),
});

// ── Manual portfolio + positions ─────────────────────────────────────────────
// A "manual" portfolio mirrors what a broker screen shows (e.g. a T212 CFD
// account). Its positions are NOT re-priced from Yahoo — the typed numbers are
// preserved verbatim by the live route.
export const manualPortfolioSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Left out = the user's base currency. */
  baseCurrency: z.enum(SUPPORTED_CURRENCIES).optional(),
  accountCurrency: z.enum(SUPPORTED_CURRENCIES).nullable().optional(),
  cash: z.number().nullable().optional(),
  accountValue: z.number().nullable().optional(),
  marginUsed: z.number().nullable().optional(),
  healthPct: z.number().min(0).max(100).nullable().optional(),
  netDeposits: z.number().nullable().optional(),
  interestPaid: z.number().nullable().optional(),
});

export const updatePortfolioSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    baseCurrency: z.enum(SUPPORTED_CURRENCIES).optional(),
    accountCurrency: z.enum(SUPPORTED_CURRENCIES).nullable().optional(),
    cash: z.number().nullable().optional(),
    accountValue: z.number().nullable().optional(),
    marginUsed: z.number().nullable().optional(),
    healthPct: z.number().min(0).max(100).nullable().optional(),
    netDeposits: z.number().nullable().optional(),
    interestPaid: z.number().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No fields to update" });

// Manual position — `ticker` is a free-text instrument label so CFDs like
// "USA Tech 100" are allowed (not just strict equity tickers).
export const manualPositionSchema = z.object({
  ticker: z.string().trim().min(1).max(40),
  shares: z.number(),
  avgCost: z.number().optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).default("USD"),
  currentPrice: z.number().optional(),
  marketValue: z.number().optional(),
  unrealizedPnl: z.number().optional(),
});

export const updateManualPositionSchema = manualPositionSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "No fields to update" });

/** Row ids are uuids / cuids; anything else is refused before it reaches the database. */
export function isSafeId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}
