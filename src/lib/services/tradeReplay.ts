/** Trade-management replay: what a closed trade would have returned under a
 * different exit rule, on daily bars. Pure — no I/O. A HISTORICAL replay for
 * process review, not a forecast and not advice.
 *
 * Daily-bar limits, stated rather than hidden:
 *  - The entry day is skipped: the bar's range cannot say what happened after
 *    the fill. Rules act from the next bar on.
 *  - When the stop and the target both fall inside one bar, the STOP counts
 *    (the conservative reading — the order of intrabar moves is unknown).
 *  - A bar that opens beyond a level (its whole range is past it) fills at that
 *    bar's close and carries `gapFill` — there is no open price in the store.
 *  - Bars are Yahoo cash prices; CFD fills differ (spread, financing). */

import { atr } from "./analytics/indicators";
import type { DailyBar, Direction } from "./journalMetrics";

export type ReplayRule =
  | { kind: "exitAtR"; r: number }
  | { kind: "trailingAtr"; mult: number; period: number }
  | { kind: "holdDays"; days: number };

export interface ReplayInput {
  bars: DailyBar[]; // ascending, may start before the entry (ATR warm-up)
  entryDay: string;
  entryPrice: number;
  direction: Direction;
  plannedStop: number | null;
}

export interface ReplayResult {
  rule: string;
  exitDay: string | null;
  exitPrice: number | null;
  r: number | null;
  reason: "target" | "stop" | "trail" | "time" | "end-of-data" | "no-data";
  gapFill: boolean;
}

export const RULE_PATTERN = /^(r[1-5]|trail[1-4](?:\.5)?|hold\d{1,2})$/;

/** "r2" → exitAtR(2), "trail2.5" → trailingAtr(2.5, 14), "hold5" → holdDays(5). */
export function parseRule(code: string): ReplayRule | null {
  if (!RULE_PATTERN.test(code)) return null;
  if (code.startsWith("r")) return { kind: "exitAtR", r: Number(code.slice(1)) };
  if (code.startsWith("trail")) return { kind: "trailingAtr", mult: Number(code.slice(5)), period: 14 };
  const days = Number(code.slice(4));
  return days >= 1 ? { kind: "holdDays", days } : null;
}

export function ruleLabel(code: string): string {
  const r = parseRule(code);
  if (!r) return code;
  if (r.kind === "exitAtR") return `Target ${r.r}R`;
  if (r.kind === "trailingAtr") return `Trail ${r.mult}×ATR(${r.period})`;
  return `Hold ${r.days}d`;
}

/** ATR(period) as of the entry bar (the last bar on or before the entry day). */
export function atrAtEntry(bars: DailyBar[], entryDay: string, period = 14): number | null {
  let idx = -1;
  for (let i = 0; i < bars.length; i++) if (bars[i].date <= entryDay) idx = i;
  if (idx < 0) return null;
  const s = atr(
    bars.map((b) => b.high),
    bars.map((b) => b.low),
    bars.map((b) => b.close),
    period,
  );
  return s[idx] ?? null;
}

/** Risk unit per share: the planned stop if there is one, else 1×ATR(14) at entry. */
export function riskUnit(input: ReplayInput): { risk: number; from: "stop" | "atr" } | null {
  const { entryPrice: e, plannedStop: s, direction: d } = input;
  if (s != null) {
    const r = d === "long" ? e - s : s - e;
    if (r > 0) return { risk: r, from: "stop" };
  }
  const a = atrAtEntry(input.bars, input.entryDay);
  return a && a > 0 ? { risk: a, from: "atr" } : null;
}

export function replay(input: ReplayInput, code: string): ReplayResult {
  const rule = parseRule(code);
  const base = { rule: code, exitDay: null, exitPrice: null, r: null, gapFill: false };
  const unit = riskUnit(input);
  const after = input.bars.filter((b) => b.date > input.entryDay);
  if (!rule || !unit || !after.length) return { ...base, reason: "no-data" };

  const long = input.direction === "long";
  const e = input.entryPrice;
  const toR = (px: number) => ((long ? px - e : e - px) / unit.risk);
  const done = (b: DailyBar, px: number, reason: ReplayResult["reason"], gapFill = false): ReplayResult => ({
    rule: code,
    exitDay: b.date,
    exitPrice: px,
    r: toR(px),
    reason,
    gapFill,
  });

  // Protective stop: planned, or the 1-unit stop implied by the ATR risk unit.
  const initialStop = long ? e - unit.risk : e + unit.risk;
  const stopHit = (b: DailyBar, stop: number) => (long ? b.low <= stop : b.high >= stop);
  const gappedStop = (b: DailyBar, stop: number) => (long ? b.high < stop : b.low > stop);

  if (rule.kind === "exitAtR") {
    const target = long ? e + rule.r * unit.risk : e - rule.r * unit.risk;
    for (const b of after) {
      if (gappedStop(b, initialStop)) return done(b, b.close, "stop", true);
      if (stopHit(b, initialStop)) return done(b, initialStop, "stop");
      const gappedTarget = long ? b.low > target : b.high < target;
      if (gappedTarget) return done(b, b.close, "target", true);
      const hitTarget = long ? b.high >= target : b.low <= target;
      if (hitTarget) return done(b, target, "target");
    }
  } else if (rule.kind === "trailingAtr") {
    const series = atr(
      input.bars.map((b) => b.high),
      input.bars.map((b) => b.low),
      input.bars.map((b) => b.close),
      rule.period,
    );
    const atrOn = new Map(input.bars.map((b, i) => [b.date, series[i]]));
    const a0 = atrAtEntry(input.bars, input.entryDay, rule.period);
    let stop =
      input.plannedStop != null && unit.from === "stop"
        ? input.plannedStop
        : a0
          ? long
            ? e - rule.mult * a0
            : e + rule.mult * a0
          : initialStop;
    for (const b of after) {
      if (gappedStop(b, stop)) return done(b, b.close, "trail", true);
      if (stopHit(b, stop)) return done(b, stop, "trail");
      const a = atrOn.get(b.date);
      if (a != null) {
        // Ratchet only: the stop never moves against the position.
        const cand = long ? b.close - rule.mult * a : b.close + rule.mult * a;
        stop = long ? Math.max(stop, cand) : Math.min(stop, cand);
      }
    }
  } else {
    const useStop = unit.from === "stop";
    for (let i = 0; i < after.length; i++) {
      const b = after[i];
      if (useStop && gappedStop(b, initialStop)) return done(b, b.close, "stop", true);
      if (useStop && stopHit(b, initialStop)) return done(b, initialStop, "stop");
      if (i + 1 >= rule.days) return done(b, b.close, "time");
    }
  }
  const last = after[after.length - 1];
  return done(last, last.close, "end-of-data");
}
