import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";

const BINANCE_BASE = process.env.BINANCE_API_URL || "https://api.binance.com";
const COINGECKO_BASE =
  process.env.COINGECKO_API_URL || "https://api.coingecko.com/api/v3";
const FETCH_TIMEOUT_MS = 12_000;

/** A normalized 24h crypto ticker (USDT-quoted). */
export interface CryptoTicker {
  /** Upstream Binance symbol, e.g. "BTCUSDT". */
  rawSymbol: string;
  /** Base asset, e.g. "BTC". */
  base: string;
  lastPrice: number;
  changePercent: number;
  /** Base-asset volume over 24h. */
  volume: number;
  /** Quote (USD-ish) volume over 24h — the liquidity figure. */
  quoteVolume: number;
  high: number;
  low: number;
  /** Number of trades in the window — a crude "interest" proxy. */
  trades: number;
}

export interface CryptoBar {
  time: number; // ms epoch (open time)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface BinanceRaw {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  volume: string;
  quoteVolume: string;
  highPrice: string;
  lowPrice: string;
  count: number;
}

// Binance leveraged tokens are {UNDERLYING}{UP|DOWN|BULL|BEAR} (e.g. BTCUP,
// ETHBULL). Detect them precisely: strip the marker and require the remaining
// underlying to ALSO trade as a USDT pair. This avoids the false-positive trap
// where a normal coin's base merely ends in those letters (JUP → "J" doesn't
// trade, so JUP is kept; BTCUP → "BTC" trades, so it's dropped).
const LEVERAGE_MARKER = /(UP|DOWN|BULL|BEAR)$/;

function isLeveragedBase(base: string, usdtBases: Set<string>): boolean {
  const m = base.match(LEVERAGE_MARKER);
  if (!m) return false;
  const underlying = base.slice(0, base.length - m[1].length);
  return underlying.length >= 2 && usdtBases.has(underlying);
}

const STABLE_BASES = new Set([
  "USDC",
  "BUSD",
  "TUSD",
  "FDUSD",
  "DAI",
  "USDP",
  "EUR",
  "GBP",
  "AEUR",
]);

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      logger.warn("Crypto upstream non-OK", { url, status: res.status });
      return null;
    }
    return (await res.json()) as T;
  } catch (error) {
    logger.warn("Crypto upstream fetch failed", {
      url,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Full-market 24h tickers for all liquid USDT pairs, sorted by quote volume
 * desc. Cached 60s. Leveraged tokens and stable/stable pairs are excluded.
 */
export async function getCryptoTickers(): Promise<CryptoTicker[]> {
  const cacheKey = "crypto:tickers:usdt";
  const cached = await getCached<CryptoTicker[]>(cacheKey);
  if (cached) return cached;

  const raw = await fetchJson<BinanceRaw[]>(
    `${BINANCE_BASE}/api/v3/ticker/24hr`,
  );
  if (!raw || !Array.isArray(raw)) return [];

  // First pass: every USDT base, so leverage detection can check underlyings.
  const usdtBases = new Set<string>();
  for (const r of raw) {
    if (r.symbol.endsWith("USDT")) usdtBases.add(r.symbol.slice(0, -4));
  }

  const tickers: CryptoTicker[] = [];
  for (const r of raw) {
    if (!r.symbol.endsWith("USDT")) continue;
    const base = r.symbol.slice(0, -4);
    if (STABLE_BASES.has(base)) continue;
    if (isLeveragedBase(base, usdtBases)) continue;

    const quoteVolume = Number(r.quoteVolume);
    const lastPrice = Number(r.lastPrice);
    if (!isFinite(quoteVolume) || !isFinite(lastPrice) || lastPrice <= 0)
      continue;

    tickers.push({
      rawSymbol: r.symbol,
      base,
      lastPrice,
      changePercent: Number(r.priceChangePercent),
      volume: Number(r.volume),
      quoteVolume,
      high: Number(r.highPrice),
      low: Number(r.lowPrice),
      trades: r.count,
    });
  }

  tickers.sort((a, b) => b.quoteVolume - a.quoteVolume);
  // Short TTL — Binance is real-time, so a ~5s UI refresh gets fresh data.
  await setCache(cacheKey, tickers, TTL.CRYPTO);
  return tickers;
}

/** A single normalized ticker by base symbol (e.g. "BTC" or "BTCUSDT"). */
export async function getCryptoTicker(
  symbol: string,
): Promise<CryptoTicker | null> {
  const raw = symbol.toUpperCase().endsWith("USDT")
    ? symbol.toUpperCase()
    : `${symbol.toUpperCase()}USDT`;
  const all = await getCryptoTickers();
  return all.find((t) => t.rawSymbol === raw) ?? null;
}

/**
 * Intraday/daily OHLCV candles for a crypto symbol.
 * interval: Binance kline intervals (1m,5m,15m,1h,4h,1d…). Cached 60s.
 */
export async function getCryptoBars(
  symbol: string,
  interval: "1m" | "5m" | "15m" | "1h" | "4h" | "1d" = "1h",
  limit = 200,
): Promise<CryptoBar[]> {
  const raw = symbol.toUpperCase().endsWith("USDT")
    ? symbol.toUpperCase()
    : `${symbol.toUpperCase()}USDT`;
  const safeLimit = Math.min(Math.max(limit, 1), 1000);
  const cacheKey = `crypto:bars:${raw}:${interval}:${safeLimit}`;
  const cached = await getCached<CryptoBar[]>(cacheKey);
  if (cached) return cached;

  const rows = await fetchJson<unknown[][]>(
    `${BINANCE_BASE}/api/v3/klines?symbol=${raw}&interval=${interval}&limit=${safeLimit}`,
  );
  if (!rows || !Array.isArray(rows)) return [];

  const bars: CryptoBar[] = rows.map((k) => ({
    time: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
  }));

  await setCache(cacheKey, bars, TTL.MOVERS);
  return bars;
}

/**
 * Display-name map for the top-N coins by market cap (CoinGecko, keyless).
 * Best-effort: returns an empty map on failure so callers fall back to base
 * symbols. Cached 24h. Keyed by UPPERCASE base symbol.
 */
export async function getCryptoNameMap(): Promise<Record<string, string>> {
  const cacheKey = "crypto:names";
  const cached = await getCached<Record<string, string>>(cacheKey);
  if (cached) return cached;

  const rows = await fetchJson<Array<{ symbol: string; name: string }>>(
    `${COINGECKO_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1`,
  );
  const map: Record<string, string> = {};
  if (rows && Array.isArray(rows)) {
    // Rows are market-cap-desc; keep the FIRST (highest-cap) name per ticker
    // so a lower-cap duplicate symbol can't clobber the canonical coin.
    for (const c of rows) {
      if (!c.symbol || !c.name) continue;
      const key = c.symbol.toUpperCase();
      if (!(key in map)) map[key] = c.name;
    }
    await setCache(cacheKey, map, TTL.FUNDAMENTALS);
  }
  return map;
}

/** A level-2 order-book snapshot: [price, quantity] ladders, best-first. */
export interface CryptoDepth {
  /** Highest bid first. */
  bids: Array<[number, number]>;
  /** Lowest ask first. */
  asks: Array<[number, number]>;
}

const DEPTH_LIMITS = new Set([5, 10, 20, 50, 100, 500, 1000]);

/**
 * Live order-book snapshot for a symbol (uncached — the desk polls it every few
 * seconds). `limit` must be a Binance-accepted depth (5/10/20/50/100/…).
 */
export async function getCryptoDepth(
  symbol: string,
  limit = 20,
): Promise<CryptoDepth | null> {
  const raw = symbol.toUpperCase().endsWith("USDT")
    ? symbol.toUpperCase()
    : `${symbol.toUpperCase()}USDT`;
  const safeLimit = DEPTH_LIMITS.has(limit) ? limit : 20;
  const data = await fetchJson<{
    bids: [string, string][];
    asks: [string, string][];
  }>(`${BINANCE_BASE}/api/v3/depth?symbol=${raw}&limit=${safeLimit}`);
  if (!data || !Array.isArray(data.bids) || !Array.isArray(data.asks))
    return null;
  const norm = (rows: [string, string][]): Array<[number, number]> =>
    rows
      .map((r) => [Number(r[0]), Number(r[1])] as [number, number])
      .filter(([p, q]) => isFinite(p) && isFinite(q) && q > 0);
  return { bids: norm(data.bids), asks: norm(data.asks) };
}

/** A single executed trade (time & sales). */
export interface CryptoTrade {
  id: number;
  price: number;
  qty: number;
  /** ms epoch. */
  time: number;
  /** true = the buyer was the maker → a sell-side aggressor (down-tick). */
  buyerMaker: boolean;
}

/** Most recent trades for a symbol, newest first (uncached — live time & sales). */
export async function getCryptoRecentTrades(
  symbol: string,
  limit = 40,
): Promise<CryptoTrade[]> {
  const raw = symbol.toUpperCase().endsWith("USDT")
    ? symbol.toUpperCase()
    : `${symbol.toUpperCase()}USDT`;
  const safeLimit = Math.min(Math.max(limit, 1), 1000);
  const rows = await fetchJson<
    Array<{
      id: number;
      price: string;
      qty: string;
      time: number;
      isBuyerMaker: boolean;
    }>
  >(`${BINANCE_BASE}/api/v3/trades?symbol=${raw}&limit=${safeLimit}`);
  if (!rows || !Array.isArray(rows)) return [];
  return rows
    .map((t) => ({
      id: t.id,
      price: Number(t.price),
      qty: Number(t.qty),
      time: t.time,
      buyerMaker: !!t.isBuyerMaker,
    }))
    .filter((t) => isFinite(t.price) && isFinite(t.qty))
    .reverse(); // Binance returns oldest→newest; show newest first.
}
