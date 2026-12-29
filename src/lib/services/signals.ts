// Signal engine — turns a price series into a ranked, explainable trade signal.
// Pure (no I/O): the API route fetches quotes/history and feeds arrays in here,
// which keeps the scoring logic exhaustively unit-testable.
//
// Composite score is a weighted blend of five classic contributors, each
// scored in [-1, 1] (bullish positive). Missing indicators (e.g. SMA200 on a
// newly-listed stock) drop out and the remaining weights are renormalised, so
// a thin history degrades gracefully instead of skewing the result.
//
// Research signals only — this is not financial advice and the app never
// places orders.

import {
  sma,
  rsi,
  macd,
  bollingerBands,
  percentB,
  atr,
  crossedAbove,
  crossedBelow,
  last,
} from "./analytics/indicators";

export type SignalAction =
  | "STRONG_BUY"
  | "BUY"
  | "HOLD"
  | "SELL"
  | "STRONG_SELL";

export type Trend = "UPTREND" | "DOWNTREND" | "SIDEWAYS";

export interface SignalIndicators {
  price: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  macd: { macd: number; signal: number; histogram: number } | null;
  bollinger: {
    upper: number;
    middle: number;
    lower: number;
    percentB: number | null;
  } | null;
  /** Average True Range (14) — volatility context, not a direction. */
  atr14: number | null;
  trend: Trend;
}

export interface Signal {
  ticker: string;
  name: string;
  action: SignalAction;
  /** Composite score, -100 (max bearish) … +100 (max bullish). */
  score: number;
  /** 0–100. Higher = more indicators available and more in agreement. */
  confidence: number;
  reasons: string[];
  indicators: SignalIndicators;
  /** ISO date of the latest price bar used. */
  asOf: string | null;
  dataPoints: number;
  /** Currency the share trades in, when a quote named it. */
  currency?: string;
  /** Higher-timeframe (weekly) trend + whether it agrees with the daily trend. */
  weeklyTrend?: Trend;
  confluence?: "aligned" | "divergent" | "neutral";
}

export interface ComputeSignalInput {
  ticker: string;
  name: string;
  closes: number[];
  highs?: number[];
  lows?: number[];
  /** Latest price; defaults to the last close. */
  currentPrice?: number;
  /** ISO date of the latest bar (for display). */
  asOf?: string | null;
}

interface Contributor {
  /** -1 … 1, bullish positive. */
  score: number;
  /** Weight in the composite. */
  weight: number;
  reason: string;
}

const WEIGHTS = {
  trend: 0.3, // SMA50 vs SMA200 (golden / death cross)
  priceVsSma50: 0.15, // price above / below the 50-day
  rsi: 0.2, // momentum / mean reversion
  macd: 0.2, // trend momentum + crossover
  bollinger: 0.15, // mean reversion at the bands
} as const;

const round = (x: number, dp = 2) => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};

const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));

/**
 * Compute a trade signal from a price history. Total: never throws, and
 * returns a HOLD with low confidence when there is too little data.
 */
export function computeSignal(input: ComputeSignalInput): Signal {
  const { ticker, name, closes } = input;
  const highs = input.highs ?? closes;
  const lows = input.lows ?? closes;
  const price =
    input.currentPrice ?? (closes.length > 0 ? closes[closes.length - 1] : 0);
  const asOf = input.asOf ?? null;

  const sma20 = last(sma(closes, 20));
  const sma50 = last(sma(closes, 50));
  const sma200 = last(sma(closes, 200));
  const rsi14 = last(rsi(closes, 14));

  const macdRes = macd(closes);
  const macdVal = last(macdRes.macd);
  const macdSignal = last(macdRes.signal);
  const macdHist = last(macdRes.histogram);

  const bb = bollingerBands(closes, 20, 2);
  const bbUpper = last(bb.upper);
  const bbMiddle = last(bb.middle);
  const bbLower = last(bb.lower);
  const bbPercentB = percentB(price, bbUpper, bbLower);

  const atr14 = last(atr(highs, lows, closes, 14));

  const trend = classifyTrend(price, sma50, sma200);

  const indicators: SignalIndicators = {
    price: round(price, 4),
    sma20: sma20 === null ? null : round(sma20, 4),
    sma50: sma50 === null ? null : round(sma50, 4),
    sma200: sma200 === null ? null : round(sma200, 4),
    rsi14: rsi14 === null ? null : round(rsi14, 2),
    macd:
      macdVal !== null && macdSignal !== null && macdHist !== null
        ? {
            macd: round(macdVal, 4),
            signal: round(macdSignal, 4),
            histogram: round(macdHist, 4),
          }
        : null,
    bollinger:
      bbUpper !== null && bbMiddle !== null && bbLower !== null
        ? {
            upper: round(bbUpper, 4),
            middle: round(bbMiddle, 4),
            lower: round(bbLower, 4),
            percentB: bbPercentB === null ? null : round(bbPercentB, 4),
          }
        : null,
    atr14: atr14 === null ? null : round(atr14, 4),
    trend,
  };

  const contributors: Contributor[] = [];

  // 1) Trend — golden / death cross, plus a fresh crossover boost.
  if (sma50 !== null && sma200 !== null) {
    const gap = sma200 !== 0 ? (sma50 - sma200) / sma200 : 0;
    // ±5% separation saturates to ±1.
    let s = clamp(gap / 0.05, -1, 1);
    const sma50Series = sma(closes, 50);
    const sma200Series = sma(closes, 200);
    let reason: string;
    if (crossedAbove(sma50Series, sma200Series)) {
      s = 1;
      reason = "Golden cross — SMA50 just crossed above SMA200";
    } else if (crossedBelow(sma50Series, sma200Series)) {
      s = -1;
      reason = "Death cross — SMA50 just crossed below SMA200";
    } else if (s > 0) {
      reason = "Uptrend — SMA50 above SMA200";
    } else if (s < 0) {
      reason = "Downtrend — SMA50 below SMA200";
    } else {
      reason = "Flat trend — SMA50 ≈ SMA200";
    }
    contributors.push({ score: s, weight: WEIGHTS.trend, reason });
  }

  // 2) Price vs SMA50.
  if (sma50 !== null && sma50 !== 0) {
    const dev = (price - sma50) / sma50;
    const s = clamp(dev / 0.05, -1, 1);
    contributors.push({
      score: s,
      weight: WEIGHTS.priceVsSma50,
      reason:
        s >= 0
          ? `Price ${pct(dev)} above the 50-day average`
          : `Price ${pct(-dev)} below the 50-day average`,
    });
  }

  // 3) RSI — oversold is bullish (mean reversion), overbought is bearish.
  if (rsi14 !== null) {
    let s: number;
    let reason: string;
    if (rsi14 <= 30) {
      s = clamp((30 - rsi14) / 30, 0, 1); // deeper oversold → stronger buy
      reason = `RSI ${round(rsi14, 1)} — oversold`;
    } else if (rsi14 >= 70) {
      s = -clamp((rsi14 - 70) / 30, 0, 1); // deeper overbought → stronger sell
      reason = `RSI ${round(rsi14, 1)} — overbought`;
    } else {
      // 30–70: mildly trend-following around the 50 midline.
      s = clamp((rsi14 - 50) / 40, -0.5, 0.5);
      reason = `RSI ${round(rsi14, 1)} — neutral`;
    }
    contributors.push({ score: s, weight: WEIGHTS.rsi, reason });
  }

  // 4) MACD — histogram sign and fresh crossovers.
  if (macdVal !== null && macdSignal !== null && macdHist !== null) {
    let s = clamp(Math.sign(macdHist) * Math.min(1, Math.abs(macdHist) / (Math.abs(macdVal) || 1)), -1, 1);
    let reason =
      macdHist >= 0
        ? "MACD above its signal line (bullish momentum)"
        : "MACD below its signal line (bearish momentum)";
    if (crossedAbove(macdRes.macd, macdRes.signal)) {
      s = clamp(s + 0.5, -1, 1);
      reason = "MACD bullish crossover";
    } else if (crossedBelow(macdRes.macd, macdRes.signal)) {
      s = clamp(s - 0.5, -1, 1);
      reason = "MACD bearish crossover";
    }
    contributors.push({ score: s, weight: WEIGHTS.macd, reason });
  }

  // 5) Bollinger %B — below the lower band is oversold, above upper overbought.
  if (bbPercentB !== null) {
    let s: number;
    let reason: string;
    if (bbPercentB <= 0.2) {
      s = clamp((0.2 - bbPercentB) / 0.4, 0, 1);
      reason = "Near/below lower Bollinger band — stretched low";
    } else if (bbPercentB >= 0.8) {
      s = -clamp((bbPercentB - 0.8) / 0.4, 0, 1);
      reason = "Near/above upper Bollinger band — stretched high";
    } else {
      s = 0;
      reason = "Mid Bollinger band — no edge";
    }
    contributors.push({ score: s, weight: WEIGHTS.bollinger, reason });
  }

  const { score, confidence } = aggregate(contributors);
  const action = toAction(score);

  // Reasons: lead with the strongest-magnitude contributors.
  const reasons = [...contributors]
    .sort((a, b) => Math.abs(b.score * b.weight) - Math.abs(a.score * a.weight))
    .map((c) => c.reason);

  return {
    ticker,
    name,
    action,
    score,
    confidence,
    reasons,
    indicators,
    asOf,
    dataPoints: closes.length,
  };
}

function classifyTrend(
  price: number,
  sma50: number | null,
  sma200: number | null,
): Trend {
  if (sma50 !== null && sma200 !== null) {
    if (sma50 > sma200 && price >= sma50) return "UPTREND";
    if (sma50 < sma200 && price <= sma50) return "DOWNTREND";
    return "SIDEWAYS";
  }
  if (sma50 !== null) {
    if (price > sma50) return "UPTREND";
    if (price < sma50) return "DOWNTREND";
  }
  return "SIDEWAYS";
}

/** Daily bars to weekly closes: the last close of each Monday-to-Sunday week. */
export function resampleWeekly(history: { date: string; close: number }[]): number[] {
  const out: number[] = [];
  let curKey = -1;
  let curClose = 0;
  for (const bar of history) {
    if (!bar.close || bar.close <= 0) continue;
    // Day 0 (1 January 1970) was a Thursday: three days on, the sevens start on Mondays.
    const key = Math.floor((new Date(bar.date).getTime() / 86_400_000 + 3) / 7);
    if (curKey === -1) curKey = key;
    if (key !== curKey) {
      out.push(curClose);
      curKey = key;
    }
    curClose = bar.close;
  }
  if (curClose > 0) out.push(curClose);
  return out;
}

/** Weekly trend from resampled weekly closes. Uses shorter MAs (10/20-week)
 * because a 1-year daily history only yields ~52 weekly bars. */
export function classifyWeeklyTrend(weeklyCloses: number[]): Trend {
  if (weeklyCloses.length < 12) return "SIDEWAYS";
  const price = weeklyCloses[weeklyCloses.length - 1];
  const s10 = last(sma(weeklyCloses, 10));
  const s20 = last(sma(weeklyCloses, 20));
  if (s10 != null && s20 != null) {
    if (price > s10 && s10 >= s20) return "UPTREND";
    if (price < s10 && s10 <= s20) return "DOWNTREND";
    return "SIDEWAYS";
  }
  if (s10 != null) {
    if (price > s10) return "UPTREND";
    if (price < s10) return "DOWNTREND";
  }
  return "SIDEWAYS";
}

/** Whether the daily and weekly trends agree (the higher-timeframe filter). */
export function confluenceOf(
  daily: Trend,
  weekly: Trend,
): "aligned" | "divergent" | "neutral" {
  if (daily === "SIDEWAYS" || weekly === "SIDEWAYS") return "neutral";
  return daily === weekly ? "aligned" : "divergent";
}

function aggregate(contributors: Contributor[]): {
  score: number;
  confidence: number;
} {
  if (contributors.length === 0) return { score: 0, confidence: 0 };

  const totalWeight = contributors.reduce((a, c) => a + c.weight, 0);
  const weighted =
    contributors.reduce((a, c) => a + c.score * c.weight, 0) / totalWeight;
  const score = clamp(round(weighted * 100, 1), -100, 100);

  // Confidence: how much of the full weight is available × directional
  // agreement among the contributors that actually have an opinion.
  const fullWeight =
    WEIGHTS.trend +
    WEIGHTS.priceVsSma50 +
    WEIGHTS.rsi +
    WEIGHTS.macd +
    WEIGHTS.bollinger;
  const availability = totalWeight / fullWeight;

  const opinions = contributors.filter((c) => c.score !== 0);
  let agreement = 1;
  if (opinions.length > 0) {
    const bullWeight = opinions
      .filter((c) => c.score > 0)
      .reduce((a, c) => a + c.weight, 0);
    const bearWeight = opinions
      .filter((c) => c.score < 0)
      .reduce((a, c) => a + c.weight, 0);
    agreement = Math.max(bullWeight, bearWeight) / (bullWeight + bearWeight);
  }

  const confidence = clamp(round(availability * agreement * 100, 0), 0, 100);
  return { score, confidence };
}

function toAction(score: number): SignalAction {
  if (score >= 50) return "STRONG_BUY";
  if (score >= 20) return "BUY";
  if (score <= -50) return "STRONG_SELL";
  if (score <= -20) return "SELL";
  return "HOLD";
}

function pct(x: number): string {
  return `${round(x * 100, 1)}%`;
}

/** Rank signals best-opportunity-first (highest score on top). */
export function rankSignals(signals: Signal[]): Signal[] {
  return [...signals].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.confidence - a.confidence;
  });
}
