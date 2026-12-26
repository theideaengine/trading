// Technical indicators — pure array math, no I/O.
// Each function returns a series aligned 1:1 with the input (null where there
// is insufficient look-back), so callers can read the latest value at [n-1]
// or inspect crossovers across the last two points. Conventions follow the
// standard definitions used by TradingView / stockcharts:
//   - SMA: simple moving average over a trailing window
//   - EMA: seeded with the SMA of the first `period` values, multiplier 2/(p+1)
//   - RSI: Wilder's smoothing (period default 14)
//   - MACD: EMA(fast) - EMA(slow), signal = EMA(macd, signalPeriod)
//   - Bollinger Bands: SMA(period) ± mult * population stddev
//   - ATR: Wilder's smoothing of True Range
// All functions are total: they never throw and guard every division.

export type Series = (number | null)[];

/** Simple moving average. sma[i] = mean(values[i-period+1 .. i]). */
export function sma(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/**
 * Exponential moving average. Seeded with the SMA of the first `period`
 * values placed at index period-1; null before that.
 */
export function ema(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);

  // Seed: SMA of the first `period` values.
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let prev = seed / period;
  out[period - 1] = prev;

  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/**
 * Relative Strength Index (Wilder). Returns 100 on a pure up-run, 0 on a
 * pure down-run, and 50 when there is no movement at all.
 */
export function rsi(values: number[], period = 14): Series {
  const out: Series = new Array(values.length).fill(null);
  if (period <= 0 || values.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = rsiFromAverages(avgGain, avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = rsiFromAverages(avgGain, avgLoss);
  }
  return out;
}

function rsiFromAverages(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0 && avgGain === 0) return 50; // no movement → neutral
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export interface MacdResult {
  macd: Series;
  signal: Series;
  histogram: Series;
}

/** MACD line, signal line, and histogram. */
export function macd(
  values: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdResult {
  const n = values.length;
  const fast = ema(values, fastPeriod);
  const slow = ema(values, slowPeriod);

  const macdLine: Series = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const f = fast[i];
    const s = slow[i];
    if (f !== null && s !== null) macdLine[i] = f - s;
  }

  // Signal line = EMA of the contiguous non-null MACD values.
  const firstIdx = macdLine.findIndex((v) => v !== null);
  const signalLine: Series = new Array(n).fill(null);
  const histogram: Series = new Array(n).fill(null);

  if (firstIdx !== -1) {
    const compact = macdLine.slice(firstIdx).map((v) => v as number);
    const sig = ema(compact, signalPeriod);
    for (let j = 0; j < sig.length; j++) {
      const i = firstIdx + j;
      signalLine[i] = sig[j];
      if (sig[j] !== null && macdLine[i] !== null) {
        histogram[i] = (macdLine[i] as number) - (sig[j] as number);
      }
    }
  }

  return { macd: macdLine, signal: signalLine, histogram };
}

export interface BollingerResult {
  upper: Series;
  middle: Series;
  lower: Series;
}

/** Bollinger Bands using population standard deviation (ddof=0). */
export function bollingerBands(
  values: number[],
  period = 20,
  mult = 2,
): BollingerResult {
  const n = values.length;
  const middle = sma(values, period);
  const upper: Series = new Array(n).fill(null);
  const lower: Series = new Array(n).fill(null);

  for (let i = period - 1; i < n; i++) {
    const m = middle[i];
    if (m === null) continue;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      variance += (values[j] - m) ** 2;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { upper, middle, lower };
}

/**
 * %B — position of price within the Bollinger band. 0 = lower band, 1 = upper
 * band, <0 below the lower band, >1 above the upper. null when the band has
 * zero width (flat series) or is unavailable.
 */
export function percentB(
  price: number,
  upper: number | null,
  lower: number | null,
): number | null {
  if (upper === null || lower === null) return null;
  const width = upper - lower;
  if (width === 0) return null;
  return (price - lower) / width;
}

/** Average True Range (Wilder). highs/lows/closes must be equal length. */
export function atr(
  highs: number[],
  lows: number[],
  closes: number[],
  period = 14,
): Series {
  const n = closes.length;
  const out: Series = new Array(n).fill(null);
  if (highs.length !== n || lows.length !== n) return out;
  if (n <= period) return out;

  const tr: number[] = new Array(n).fill(0);
  tr[0] = highs[0] - lows[0];
  for (let i = 1; i < n; i++) {
    tr[i] = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1]),
    );
  }

  // Seed: simple average of the first `period` true ranges at index `period`.
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += tr[i];
  let prev = sum / period;
  out[period] = prev;

  for (let i = period + 1; i < n; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** True when seriesA crossed from at-or-below seriesB to strictly above on the last bar. */
export function crossedAbove(a: Series, b: Series): boolean {
  const n = a.length;
  if (n < 2 || b.length !== n) return false;
  const a0 = a[n - 2];
  const a1 = a[n - 1];
  const b0 = b[n - 2];
  const b1 = b[n - 1];
  if (a0 === null || a1 === null || b0 === null || b1 === null) return false;
  return a0 <= b0 && a1 > b1;
}

/** True when seriesA crossed from at-or-above seriesB to strictly below on the last bar. */
export function crossedBelow(a: Series, b: Series): boolean {
  const n = a.length;
  if (n < 2 || b.length !== n) return false;
  const a0 = a[n - 2];
  const a1 = a[n - 1];
  const b0 = b[n - 2];
  const b1 = b[n - 1];
  if (a0 === null || a1 === null || b0 === null || b1 === null) return false;
  return a0 >= b0 && a1 < b1;
}

/** Last non-null value of a series, or null. */
export function last(series: Series): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] !== null) return series[i];
  }
  return null;
}

// ───────────────────────────────────────────────────────────────────────────
// Day-trading indicator pack (ported from je-suis-tm/quant-trading concepts).
// All pure, total, no I/O — same conventions as the indicators above.
// ───────────────────────────────────────────────────────────────────────────

/**
 * Awesome Oscillator — momentum from the median price.
 * AO = SMA(median, 5) − SMA(median, 34), median = (high + low) / 2.
 * Positive = bullish momentum; rising = accelerating.
 */
export function awesomeOscillator(
  highs: number[],
  lows: number[],
): Series {
  const n = highs.length;
  const out: Series = new Array(n).fill(null);
  if (lows.length !== n) return out;
  const median = new Array(n);
  for (let i = 0; i < n; i++) median[i] = (highs[i] + lows[i]) / 2;
  const fast = sma(median, 5);
  const slow = sma(median, 34);
  for (let i = 0; i < n; i++) {
    const f = fast[i];
    const s = slow[i];
    if (f !== null && s !== null) out[i] = f - s;
  }
  return out;
}

export interface HeikinAshiCandle {
  open: number;
  high: number;
  low: number;
  close: number;
}

/**
 * Heikin-Ashi candles — smoothed price that filters intrabar noise.
 * HA-close = (O+H+L+C)/4; HA-open = (prevHAopen + prevHAclose)/2.
 * Consecutive same-colour candles indicate trend strength/quality.
 */
export function heikinAshi(
  opens: number[],
  highs: number[],
  lows: number[],
  closes: number[],
): HeikinAshiCandle[] {
  const n = closes.length;
  const out: HeikinAshiCandle[] = [];
  if (opens.length !== n || highs.length !== n || lows.length !== n) return out;

  for (let i = 0; i < n; i++) {
    const haClose = (opens[i] + highs[i] + lows[i] + closes[i]) / 4;
    const haOpen =
      i === 0
        ? (opens[i] + closes[i]) / 2
        : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(highs[i], haOpen, haClose);
    const haLow = Math.min(lows[i], haOpen, haClose);
    out.push({ open: haOpen, high: haHigh, low: haLow, close: haClose });
  }
  return out;
}

/**
 * Count of consecutive same-direction Heikin-Ashi candles at the end of the
 * series. Positive = bullish run length, negative = bearish run length.
 * A longer run = a cleaner, more persistent trend.
 */
export function heikinAshiTrendRun(candles: HeikinAshiCandle[]): number {
  if (candles.length === 0) return 0;
  const dir = (c: HeikinAshiCandle) => Math.sign(c.close - c.open);
  let run = 0;
  const lastDir = dir(candles[candles.length - 1]);
  if (lastDir === 0) return 0;
  for (let i = candles.length - 1; i >= 0; i--) {
    if (dir(candles[i]) === lastDir) run++;
    else break;
  }
  return run * lastDir;
}

export interface ParabolicSarResult {
  /** SAR value per bar (the trailing stop). */
  sar: Series;
  /** +1 uptrend, −1 downtrend, null until seeded. */
  trend: (number | null)[];
}

/**
 * Parabolic SAR (Wilder). Trailing stop-and-reverse — when price crosses the
 * SAR dot, the trend flips. step/max are the acceleration factor bounds.
 */
export function parabolicSar(
  highs: number[],
  lows: number[],
  step = 0.02,
  max = 0.2,
): ParabolicSarResult {
  const n = highs.length;
  const sar: Series = new Array(n).fill(null);
  const trend: (number | null)[] = new Array(n).fill(null);
  if (lows.length !== n || n < 2) return { sar, trend };

  // Seed: assume an uptrend off the first two bars.
  let up = highs[1] >= highs[0];
  let af = step;
  let ep = up ? highs[0] : lows[0]; // extreme point
  let sarVal = up ? lows[0] : highs[0];
  sar[1] = sarVal;
  trend[1] = up ? 1 : -1;

  for (let i = 2; i < n; i++) {
    sarVal = sarVal + af * (ep - sarVal);
    // Snapshot the extreme point BEFORE this bar's update so a reversal on a
    // wide outside bar seeds the new trend's SAR from the prior trend's true
    // extreme, not from the current bar's fresh high/low.
    const priorEp = ep;

    if (up) {
      // SAR can't exceed the prior two lows.
      sarVal = Math.min(sarVal, lows[i - 1], lows[i - 2]);
      if (highs[i] > ep) {
        ep = highs[i];
        af = Math.min(af + step, max);
      }
      if (lows[i] < sarVal) {
        // flip to downtrend
        up = false;
        sarVal = priorEp;
        ep = lows[i];
        af = step;
      }
    } else {
      sarVal = Math.max(sarVal, highs[i - 1], highs[i - 2]);
      if (lows[i] < ep) {
        ep = lows[i];
        af = Math.min(af + step, max);
      }
      if (highs[i] > sarVal) {
        up = true;
        sarVal = priorEp;
        ep = highs[i];
        af = step;
      }
    }

    sar[i] = sarVal;
    trend[i] = up ? 1 : -1;
  }

  return { sar, trend };
}

/**
 * VWAP — Volume-Weighted Average Price, cumulative over the supplied bars.
 * Typical price = (high+low+close)/3. Price above VWAP = buyers in control.
 * For a true intraday VWAP, pass only the current session's bars.
 */
export function vwap(
  highs: number[],
  lows: number[],
  closes: number[],
  volumes: number[],
): Series {
  const n = closes.length;
  const out: Series = new Array(n).fill(null);
  if (highs.length !== n || lows.length !== n || volumes.length !== n)
    return out;

  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < n; i++) {
    const typical = (highs[i] + lows[i] + closes[i]) / 3;
    cumPV += typical * volumes[i];
    cumV += volumes[i];
    out[i] = cumV > 0 ? cumPV / cumV : null;
  }
  return out;
}

export interface DualThrustLevels {
  /** Range over the lookback: max(HH−LC, HC−LL). */
  range: number;
  /** Long trigger: open + k1·range. A break above is a momentum entry. */
  buyLine: number;
  /** Short trigger: open − k2·range. */
  sellLine: number;
}

/**
 * Dual Thrust opening-range breakout levels (Michael Chalek). Computes the
 * lookback range from the last `lookback` bars and projects buy/sell trigger
 * lines off the reference open. The classic day-trade breakout setup.
 */
export function dualThrustLevels(
  highs: number[],
  lows: number[],
  closes: number[],
  open: number,
  lookback = 4,
  k1 = 0.5,
  k2 = 0.5,
): DualThrustLevels | null {
  const n = closes.length;
  if (highs.length !== n || lows.length !== n || n < lookback || lookback < 1)
    return null;

  const start = n - lookback;
  let hh = -Infinity;
  let ll = Infinity;
  let hc = -Infinity;
  let lc = Infinity;
  for (let i = start; i < n; i++) {
    if (highs[i] > hh) hh = highs[i];
    if (lows[i] < ll) ll = lows[i];
    if (closes[i] > hc) hc = closes[i];
    if (closes[i] < lc) lc = closes[i];
  }
  const range = Math.max(hh - lc, hc - ll);
  return {
    range,
    buyLine: open + k1 * range,
    sellLine: open - k2 * range,
  };
}
