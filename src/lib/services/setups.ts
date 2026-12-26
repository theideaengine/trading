import { sma, ema, rsi } from "./analytics/indicators";

/* Named chart-setup detection over daily bars. Pure + deterministic (no I/O),
 * built on the same indicator primitives as the signals engine. Flags only
 * well-defined, mechanical setups — research/education, never trade advice. */

export type SetupBias = "bullish" | "bearish" | "neutral";

export interface Setup {
  key: string;
  label: string;
  bias: SetupBias;
  detail: string;
}

const lastNum = (s: (number | null)[]): number | null => {
  for (let i = s.length - 1; i >= 0; i--) if (s[i] != null) return s[i] as number;
  return null;
};

export function detectSetups(
  closes: number[],
  highs: number[],
  lows: number[],
  volumes: number[],
): Setup[] {
  const out: Setup[] = [];
  const n = closes.length;
  if (n < 30) return out;

  const last = closes[n - 1];
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const sma50 = lastNum(s50);
  const sma200 = lastNum(s200);
  const ema20 = lastNum(ema(closes, 20));
  const rsiSeries = rsi(closes, 14);
  const rsiLast = rsiSeries[n - 1];
  const rsiPrev = rsiSeries[n - 2];

  const trendUp = sma50 != null && sma200 != null && last > sma50 && sma50 > sma200;
  const trendDown =
    sma50 != null && sma200 != null && last < sma50 && sma50 < sma200;

  // 1. Pullback to the 20-EMA inside an uptrend (buy-the-dip zone)
  if (trendUp && ema20 != null) {
    const dist = Math.abs(last - ema20) / ema20;
    if (dist <= 0.02 && last >= ema20 * 0.985) {
      out.push({
        key: "pullback_ema20",
        label: "Pullback to 20-EMA",
        bias: "bullish",
        detail: `Uptrend; price within ${(dist * 100).toFixed(1)}% of the rising 20-EMA — classic continuation entry zone.`,
      });
    }
  }

  // 2. At / near the 52-week high (relative strength, breakout watch)
  const hi252 = Math.max(...highs.slice(-252));
  if (hi252 > 0 && last >= hi252 * 0.98) {
    out.push({
      key: "near_52w_high",
      label: "52-Week High",
      bias: "bullish",
      detail: `Within 2% of the 52-week high (${hi252.toFixed(2)}) — strong relative strength.`,
    });
  }

  // 3. Base breakout — close above the prior 20-day range high on volume
  if (n >= 22) {
    const prior20High = Math.max(...highs.slice(-21, -1));
    const avgVol20 = volumes.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;
    const volToday = volumes[n - 1] ?? 0;
    if (last > prior20High && avgVol20 > 0 && volToday > avgVol20 * 1.3) {
      out.push({
        key: "base_breakout",
        label: "Base Breakout",
        bias: "bullish",
        detail: `Closed above the 20-day range high on ${(volToday / avgVol20).toFixed(1)}× average volume.`,
      });
    }
  }

  // 4. RSI oversold reversal — crossed back above 30
  if (rsiPrev != null && rsiLast != null && rsiPrev < 30 && rsiLast >= 30) {
    out.push({
      key: "rsi_reversal",
      label: "Oversold Reversal",
      bias: "bullish",
      detail: `RSI(14) crossed back above 30 (now ${rsiLast.toFixed(0)}) — momentum turning up from oversold.`,
    });
  }

  // 5. Overbought / extended (risk caution, not a long entry)
  if (rsiLast != null && rsiLast > 75) {
    out.push({
      key: "overbought",
      label: "Overbought",
      bias: "neutral",
      detail: `RSI(14) ${rsiLast.toFixed(0)} — extended; poor risk/reward to chase here.`,
    });
  }

  // 6/7. Golden / death cross within the last 5 bars
  for (let k = 1; k <= 5; k++) {
    const i = n - k;
    const a50 = s50[i];
    const a200 = s200[i];
    const p50 = s50[i - 1];
    const p200 = s200[i - 1];
    if (a50 != null && a200 != null && p50 != null && p200 != null) {
      if (p50 <= p200 && a50 > a200) {
        out.push({
          key: "golden_cross",
          label: "Golden Cross",
          bias: "bullish",
          detail: `50-DMA crossed above the 200-DMA ${k} bar${k > 1 ? "s" : ""} ago — long-term trend turning up.`,
        });
        break;
      }
      if (p50 >= p200 && a50 < a200) {
        out.push({
          key: "death_cross",
          label: "Death Cross",
          bias: "bearish",
          detail: `50-DMA crossed below the 200-DMA ${k} bar${k > 1 ? "s" : ""} ago — long-term trend turning down.`,
        });
        break;
      }
    }
  }

  // 8. Plain downtrend context (only when no other setup fired)
  if (trendDown && out.length === 0) {
    out.push({
      key: "downtrend",
      label: "Downtrend",
      bias: "bearish",
      detail: `Price below a falling 50/200-DMA stack — no long setup; wait for a base.`,
    });
  }

  return out;
}
