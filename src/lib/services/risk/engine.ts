/** Risk-sheet + stress engine. Pure: takes the book and the already-loaded
 * price / FX / event data and returns plain JSON. No I/O, so it is unit-tested
 * with synthetic series and reproducible by hand.
 *
 * Method:
 * - base-currency value = local price ÷ ECB rate of its currency × ECB rate of the base currency
 *   (units per EUR, crossed through the euro) on or before that day;
 * - vol / correlation / beta from WEEKLY (Friday) log returns, 3 years;
 * - drawdowns on the daily base-currency series;
 * - a line whose own history does not cover a metric's window uses its sleeve
 *   proxy for that metric, and says so (`basis: "proxy"`);
 * - missing data is flagged, never silently zeroed. */

import type { Book, BookLine } from "./book";
import type { EventPayload, LoadedSeries } from "./data";
import { PROXIES, BENCH_MSCIW, BENCH_SPX, instrumentFor, type ProxyKey } from "./instruments";
import {
  currentDrawdown,
  maxDrawdown,
  worstRollingReturn,
  logReturnsOnGrid,
  annualVol,
  beta,
  covMatrix,
} from "./metrics";
import {
  riskDecomposition,
  effectiveByRisk,
  effectiveByWeight,
  diversificationRatio,
  groupCovariance,
} from "./portfolio";
import { EPISODES, worstEntryToTrough, sleeveShock, currencyShock, type Episode } from "./replay";
import {
  type Series,
  toBase,
  flat,
  cashInBase,
  fridayGrid,
  historyYears,
  sampleOn,
  splice,
  first,
  last,
} from "./series";
import type {
  Basis,
  ConcentrationRow,
  DataFlag,
  HoldingRow,
  RiskSheet,
  SleeveRow,
  StressResult,
  StressRow,
} from "./types";

export interface EngineInput {
  book: Book;
  series: Map<string, LoadedSeries>;
  fx: Map<string, Series>;
  events?: Map<string, { payload: EventPayload; fetchedAt: string }>;
  /** ISO date "today" (injected for reproducibility). */
  today: string;
  /** The currency every value is shown in (the user's base currency); euro when left out. */
  base?: string;
}

/** Lines with less own history than this count as "partly on proxy". */
export const PROXY_THRESHOLD_YEARS = 5;
const WEEKS_RISK = 156;
const WEEKS_VOL = 52;

interface PreparedLine {
  line: BookLine;
  isCash: boolean;
  own: Series | null;
  ownYears: number;
  proxy: Series | null;
  proxyKey: ProxyKey;
  notes: string[];
}

interface Prepared {
  grid: string[];
  lines: PreparedLine[];
  bench: { msciw: Series | null; spx: Series | null };
  flags: DataFlag[];
  pricesAsOf: string | null;
  weeklyGrid: string[];
}

/** The base currency of one engine run. */
function baseOf(input: EngineInput): string {
  return input.base ?? input.book.currency ?? "EUR";
}

function baseSeries(
  symbol: string,
  input: EngineInput,
  flags: DataFlag[],
  memo: Map<string, Series | null>,
): Series | null {
  const base = baseOf(input);
  if (memo.has(symbol)) return memo.get(symbol)!;
  const loaded = input.series.get(symbol);
  let out: Series | null = null;
  if (!loaded || !loaded.series.dates.length) {
    flags.push({ symbol, message: loaded?.error ? `no price data (${loaded.error})` : "no price data yet" });
  } else if (loaded.currency !== "EUR" && loaded.currency !== base && !input.fx.get(loaded.currency)) {
    flags.push({ symbol, message: `no ECB rate for ${loaded.currency} — cannot value in ${base}` });
  } else if (base !== "EUR" && !input.fx.get(base)) {
    flags.push({ symbol, message: `no ECB rate for ${base} — cannot value in ${base}` });
  } else {
    const s = toBase(loaded.series, loaded.currency, input.fx.get(loaded.currency) ?? null, base, input.fx.get(base) ?? null);
    out = s.dates.length ? s : null;
    if (!out) flags.push({ symbol, message: "no overlap with ECB rates" });
  }
  memo.set(symbol, out);
  return out;
}

function prepare(input: EngineInput): Prepared {
  const flags: DataFlag[] = [];
  const memo = new Map<string, Series | null>();
  const base = baseOf(input);
  const usd = input.fx.get("USD") ?? null;
  const msciw = baseSeries(BENCH_MSCIW, input, flags, memo);
  const spx = baseSeries(BENCH_SPX, input, flags, memo);
  // Master daily calendar = MSCI World in the base currency (as in the research); fall back to ECB days.
  const grid = msciw?.dates ?? usd?.dates ?? [];
  const baseFlat = flat(grid.length ? grid : ["1999-01-04", input.today]);

  const proxySeries = (k: ProxyKey): Series | null => {
    if (k === "BASE_FLAT") return baseFlat;
    if (k === "USD_CASH") return base === "USD" ? baseFlat : usd ? cashInBase(usd, base, input.fx.get(base) ?? null) : null;
    const sym = PROXIES[k].symbol!;
    return baseSeries(sym, input, flags, memo);
  };

  const lines: PreparedLine[] = input.book.lines.map((line) => {
    const isCash = !line.priceSymbol;
    const notes: string[] = [];
    let own: Series | null = null;
    if (!isCash) {
      own = baseSeries(line.priceSymbol!, input, flags, memo);
      const loaded = input.series.get(line.priceSymbol!);
      for (const n of loaded?.notes ?? []) if (n.code !== "NULLS_DROPPED") notes.push(n.detail);
      if (line.aliasNote) notes.push(line.aliasNote);
    }
    const proxy = isCash ? baseFlat : proxySeries(line.proxy);
    if (!isCash && !proxy) notes.push(`proxy ${PROXIES[line.proxy].label} has no data`);
    return { line, isCash, own, ownYears: own ? historyYears(own) : 0, proxy, proxyKey: line.proxy, notes };
  });

  // Weekly window ends on the last Friday that the benchmark covers.
  const lastBench = msciw ? last(msciw)! : input.today;
  const end = lastBench < input.today ? lastBench : input.today;
  const weeklyGrid = fridayGrid(end, WEEKS_RISK);

  let pricesAsOf: string | null = null;
  for (const l of lines) {
    if (l.own) {
      const d = last(l.own)!;
      if (!pricesAsOf || d < pricesAsOf) pricesAsOf = d;
    }
  }
  return { grid, lines, bench: { msciw, spx }, flags: dedupeFlags(flags), pricesAsOf, weeklyGrid };
}

function dedupeFlags(f: DataFlag[]): DataFlag[] {
  const seen = new Set<string>();
  return f.filter((x) => {
    const k = `${x.symbol}|${x.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Own series if it starts on/before `from`, else proxy if it does, else null. */
function pickFrom(pl: PreparedLine, from: string, allowOwn = true): { s: Series | null; basis: Basis } {
  if (pl.isCash) return { s: pl.proxy, basis: "cash" };
  if (allowOwn && pl.own && first(pl.own)! <= from) return { s: pl.own, basis: "own" };
  if (pl.proxy && first(pl.proxy)! <= from) return { s: pl.proxy, basis: "proxy" };
  return { s: null, basis: "missing" };
}

/** Weekly log returns for a line over the given Friday grid (cash = zeros). */
function weekly(pl: PreparedLine, grid: string[], allowOwn = true): { r: number[] | null; basis: Basis } {
  const n = grid.length - 1;
  if (pl.isCash) return { r: new Array(n).fill(0), basis: "cash" };
  const { s, basis } = pickFrom(pl, grid[0], allowOwn);
  if (!s) return { r: null, basis: "missing" };
  const r = logReturnsOnGrid(s, grid);
  if (r.some((x) => x == null)) return { r: null, basis: "missing" };
  return { r: r as number[], basis };
}

/* ------------------------------------------------------------------ */
/* Replays                                                             */
/* ------------------------------------------------------------------ */

interface ReplayOut {
  episode: Episode;
  entryDate: string | null;
  troughDate: string | null;
  bookReturn: number;
  contrib: number[];
  basis: Basis[];
  heldFlat: string[];
  ownPct: number;
}

function replayEpisode(p: Prepared, weights: number[], ep: Episode, variant: "own" | "proxy"): ReplayOut {
  const days = p.grid.filter((d) => d >= ep.from && d <= ep.to);
  const basis: Basis[] = [];
  const heldFlat: string[] = [];
  const M: number[][] = [];
  let ownW = 0;
  let totW = 0;
  p.lines.forEach((pl, k) => {
    const pick = pickFrom(pl, ep.from, variant === "own");
    const s = pick.s;
    let b = pick.basis;
    if (!s) {
      b = "flat";
      heldFlat.push(pl.line.label);
    }
    basis.push(b);
    const vals = s ? sampleOn(s, days) : days.map(() => 1);
    // pickFrom guarantees coverage from ep.from; guard anyway.
    M.push(vals.map((v) => (v != null && v > 0 ? v : 1)));
    totW += Math.abs(weights[k]);
    if (b === "own" || b === "cash") ownW += Math.abs(weights[k]);
  });
  const w = worstEntryToTrough(M, weights);
  return {
    episode: ep,
    entryDate: w.bookReturn < 0 ? days[w.entry] : null,
    troughDate: w.bookReturn < 0 ? days[w.trough] : null,
    bookReturn: w.bookReturn,
    contrib: w.contrib,
    basis,
    heldFlat,
    ownPct: totW > 0 ? ownW / totW : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Constant-weight sleeve / book paths                                 */
/* ------------------------------------------------------------------ */

function splicedFor(pl: PreparedLine): Series | null {
  if (pl.isCash) return pl.proxy;
  if (pl.own && pl.proxy) return splice(pl.own, pl.proxy);
  return pl.own ?? pl.proxy;
}

/** Daily-rebalanced constant-weight path. `strict`: start when every line has
 * data; otherwise lines without data yet are held flat (and reported). */
function constantMix(
  p: Prepared,
  idx: number[],
  weights: number[],
  strict: boolean,
): { path: Series; since: string; heldFlat: { label: string; until: string }[] } | null {
  if (!idx.length || !p.grid.length) return null;
  const vals = idx.map((k) => {
    const s = splicedFor(p.lines[k]);
    return s ? sampleOn(s, p.grid) : p.grid.map(() => null);
  });
  let start = 0;
  if (strict) {
    start = p.grid.findIndex((_, t) => vals.every((v) => v[t] != null));
    if (start < 0) return null;
  }
  const wsum = idx.reduce((a, k) => a + weights[k], 0);
  if (wsum === 0) return null;
  const heldFlat: { label: string; until: string }[] = [];
  if (!strict) {
    idx.forEach((k, j) => {
      const firstI = vals[j].findIndex((v) => v != null);
      if (firstI > 0) heldFlat.push({ label: p.lines[k].line.label, until: p.grid[firstI] });
      if (firstI < 0) heldFlat.push({ label: p.lines[k].line.label, until: "never" });
    });
  }
  const dates: string[] = [p.grid[start]];
  const values: number[] = [1];
  let level = 1;
  for (let t = start + 1; t < p.grid.length; t++) {
    let r = 0;
    idx.forEach((k, j) => {
      const a = vals[j][t - 1];
      const b = vals[j][t];
      if (a != null && b != null && a > 0) r += weights[k] * (b / a - 1);
    });
    level *= 1 + r / wsum;
    dates.push(p.grid[t]);
    values.push(level);
  }
  return { path: { dates, values }, since: p.grid[start], heldFlat };
}

/* ------------------------------------------------------------------ */
/* Risk sheet                                                          */
/* ------------------------------------------------------------------ */

function nextEvent(
  symbol: string | null,
  input: EngineInput,
): HoldingRow["nextEvent"] {
  if (!symbol) return null;
  const ev = input.events?.get(symbol)?.payload;
  if (!ev) return null;
  const today = input.today;
  const e = (ev.earningsDates ?? []).find((d) => d.slice(0, 10) >= today);
  if (e) return { kind: "earnings", date: e.slice(0, 10), estimate: ev.isEarningsDateEstimate ?? null };
  if (ev.exDividendDate && ev.exDividendDate >= today) return { kind: "ex-div", date: ev.exDividendDate, estimate: null };
  return null;
}

export function computeRiskSheet(input: EngineInput): RiskSheet {
  const p = prepare(input);
  const { book } = input;
  const total = book.totalValue;
  const weights = p.lines.map((pl) => pl.line.weight);
  const sleeves = book.sleeves;
  const sleeveIdx = new Map(sleeves.map((s, i) => [s, i]));
  const groupOf = p.lines.map((pl) => sleeveIdx.get(pl.line.sleeve) ?? 0);
  const flags = [...p.flags];

  // ---- weekly risk model (3y) --------------------------------------
  const wg = p.weeklyGrid;
  const volGrid = wg.slice(wg.length - 1 - WEEKS_VOL);
  const benchM = p.bench.msciw ? logReturnsOnGrid(p.bench.msciw, wg) : null;
  const benchS = p.bench.spx ? logReturnsOnGrid(p.bench.spx, wg) : null;
  const mOk = benchM && benchM.every((x) => x != null) ? (benchM as number[]) : null;
  const sOk = benchS && benchS.every((x) => x != null) ? (benchS as number[]) : null;

  const wk = p.lines.map((pl) => weekly(pl, wg));
  const R = wk.map((x) => x.r ?? new Array(wg.length - 1).fill(0));
  wk.forEach((x, k) => {
    if (!x.r && !p.lines[k].isCash)
      flags.push({ symbol: p.lines[k].line.priceSymbol ?? p.lines[k].line.label, message: "no 3-year weekly series (own or proxy) — risk share counted as 0" });
  });
  const C = covMatrix(R, 52);
  const dec = riskDecomposition(weights, C);
  const { wg: sleeveW, Cg } = groupCovariance(weights, C, groupOf, sleeves.length);
  const sleeveDec = riskDecomposition(sleeveW, Cg);

  // Proxy-only check (the research's method: every line on its sleeve proxy).
  const wkProxy = p.lines.map((pl) => weekly(pl, wg, false));
  const Rp = wkProxy.map((x) => x.r ?? new Array(wg.length - 1).fill(0));
  const Cp = covMatrix(Rp, 52);
  const gp = groupCovariance(weights, Cp, groupOf, sleeves.length);
  const sleeveDecP = riskDecomposition(gp.wg, gp.Cg);

  const topOf = (rc: number[]) => {
    let bi = -1;
    rc.forEach((v, i) => {
      if (bi < 0 || v > rc[bi]) bi = i;
    });
    return bi >= 0 ? { sleeve: sleeves[bi], weight: sleeveW[bi], riskShare: rc[bi] } : null;
  };

  const concentration: ConcentrationRow[] = [
    {
      level: "Lines (own history, proxy where short)",
      effectiveByWeight: effectiveByWeight(weights),
      effectiveByRisk: effectiveByRisk(dec.rc),
      dr2: diversificationRatio(weights, C) ** 2,
      bookVol: dec.vol,
      topSleeve: null,
    },
    {
      level: "Sleeves (own history, proxy where short)",
      effectiveByWeight: effectiveByWeight(sleeveW),
      effectiveByRisk: effectiveByRisk(sleeveDec.rc),
      dr2: diversificationRatio(sleeveW, Cg) ** 2,
      bookVol: sleeveDec.vol,
      topSleeve: topOf(sleeveDec.rc),
    },
    {
      level: "Sleeves (proxies only — research method)",
      effectiveByWeight: effectiveByWeight(gp.wg),
      effectiveByRisk: effectiveByRisk(sleeveDecP.rc),
      dr2: diversificationRatio(gp.wg, gp.Cg) ** 2,
      bookVol: sleeveDecP.vol,
      topSleeve: topOf(sleeveDecP.rc),
    },
  ];

  // ---- replays (own-history variant) -------------------------------
  const replays = EPISODES.map((ep) => replayEpisode(p, weights, ep, "own"));
  const worst = replays.reduce<ReplayOut | null>((a, r) => (!a || r.bookReturn < a.bookReturn ? r : a), null);
  const r2022 = replays.find((r) => r.episode.id === "y2022") ?? null;

  // ---- holdings ------------------------------------------------------
  const holdings: HoldingRow[] = p.lines.map((pl, k) => {
    const l = pl.line;
    const proxyColumns: string[] = [];
    const proxyLabel = PROXIES[pl.proxyKey].label;
    const cashRow = pl.isCash;

    // Full-history facts: own when at least 1 year, else proxy.
    const fullBasis: Basis = cashRow ? "cash" : pl.own && pl.ownYears >= 1 ? "own" : pl.proxy ? "proxy" : "missing";
    const fullS = fullBasis === "own" ? pl.own : fullBasis === "proxy" ? pl.proxy : null;
    if (fullBasis === "proxy") proxyColumns.push("max drawdown");
    const mdd = cashRow || !fullS ? null : maxDrawdown(fullS);

    const curBasis: Basis = cashRow ? "cash" : pl.own ? "own" : pl.proxy ? "proxy" : "missing";
    const curS = curBasis === "own" ? pl.own : curBasis === "proxy" ? pl.proxy : null;
    if (curBasis === "proxy") proxyColumns.push("drawdown from high");
    const cdd = cashRow || !curS ? null : currentDrawdown(curS);

    const w5Basis: Basis = cashRow
      ? "cash"
      : pl.own && pl.ownYears >= 5
        ? "own"
        : pl.proxy && historyYears(pl.proxy) >= 5
          ? "proxy"
          : "missing";
    if (w5Basis === "proxy") proxyColumns.push("worst 5y");
    const w5S = w5Basis === "own" ? pl.own : w5Basis === "proxy" ? pl.proxy : null;
    const w5 = cashRow || !w5S ? null : worstRollingReturn(w5S, 5);

    const v1 = weekly(pl, volGrid);
    if (v1.basis === "proxy") proxyColumns.push("1y vol");
    const vol1y = cashRow ? 0 : v1.r ? annualVol(v1.r, 52) : null;

    const b = wk[k];
    if (b.basis === "proxy") proxyColumns.push("beta / risk share");
    const bm = !cashRow && b.r && mOk ? beta(b.r, mOk) : cashRow ? 0 : null;
    const bs = !cashRow && b.r && sOk ? beta(b.r, sOk) : cashRow ? 0 : null;

    const rep = r2022;
    const repBasis: Basis = rep ? rep.basis[k] : "missing";
    if (repBasis === "proxy") proxyColumns.push("2022 replay");

    return {
      key: l.key,
      ticker: l.ticker,
      label: l.label,
      sleeve: l.sleeve,
      value: l.value,
      weight: l.weight,
      aliasNote: l.aliasNote,
      valuation: l.valuation,
      maxDd: {
        value: mdd
          ? {
              dd: mdd.dd,
              peakDate: mdd.peakDate,
              troughDate: mdd.troughDate,
              recovered: mdd.recovered,
              recoveryDate: mdd.recoveryDate,
              underwaterYears: mdd.underwaterYears,
            }
          : null,
        basis: fullBasis,
      },
      currentDd: { value: cdd, basis: curBasis },
      worst5y: { value: w5, basis: w5Basis },
      vol1y: { value: vol1y, basis: cashRow ? "cash" : v1.basis },
      betaMsciw: { value: bm, basis: cashRow ? "cash" : b.basis },
      betaSpx: { value: bs, basis: cashRow ? "cash" : b.basis },
      riskShare: dec.rc[k] ?? 0,
      riskBasis: cashRow ? "cash" : b.basis,
      replay2022Value: rep ? rep.contrib[k] * total : null,
      replay2022Basis: repBasis,
      nextEvent: nextEvent(l.priceSymbol, input),
      ownYears: pl.ownYears,
      ownFrom: pl.own ? first(pl.own) : null,
      proxyLabel,
      proxyColumns,
      dataNotes: pl.notes,
    };
  });

  // ---- sleeves ---------------------------------------------------------
  const sleeveRows: SleeveRow[] = sleeves.map((s, gi) => {
    const idx = p.lines.map((_, k) => k).filter((k) => groupOf[k] === gi);
    const mix = constantMix(p, idx, weights, true);
    const mdd = mix ? maxDrawdown(mix.path) : null;
    const onProxy = idx.filter((k) => !p.lines[k].isCash && p.lines[k].ownYears < PROXY_THRESHOLD_YEARS).length;
    const proxies = [...new Set(idx.filter((k) => !p.lines[k].isCash).map((k) => PROXIES[p.lines[k].proxyKey].label))];
    return {
      sleeve: s,
      value: idx.reduce((a, k) => a + p.lines[k].line.value, 0),
      weight: sleeveW[gi],
      riskShare: sleeveDec.rc[gi] ?? 0,
      maxDd:
        mdd && mix
          ? {
              dd: mdd.dd,
              peakDate: mdd.peakDate,
              troughDate: mdd.troughDate,
              recovered: mdd.recovered,
              underwaterYears: mdd.underwaterYears,
              since: mix.since,
            }
          : null,
      worstReplayValue: worst ? idx.reduce((a, k) => a + worst.contrib[k] * total, 0) : 0,
      lines: idx.length,
      onProxy,
      proxyLabel: proxies.join(", ") || "cash",
    };
  });

  const allIdx = p.lines.map((_, k) => k);
  const bookMix = constantMix(p, allIdx, weights, false);
  const bookMdd = bookMix ? maxDrawdown(bookMix.path) : null;
  if (bookMix)
    for (const h of bookMix.heldFlat)
      flags.push({ symbol: h.label, message: `book max drawdown holds this line flat until ${h.until} (no data or proxy before)` });
  const linesOnProxy = p.lines.filter((pl) => !pl.isCash && pl.ownYears < PROXY_THRESHOLD_YEARS).length;
  const totalRow: SleeveRow = {
    sleeve: "Book",
    value: total,
    weight: weights.reduce((a, b) => a + b, 0),
    riskShare: dec.rc.reduce((a, b) => a + b, 0),
    maxDd:
      bookMdd && bookMix
        ? {
            dd: bookMdd.dd,
            peakDate: bookMdd.peakDate,
            troughDate: bookMdd.troughDate,
            recovered: bookMdd.recovered,
            underwaterYears: bookMdd.underwaterYears,
            since: bookMix.since,
          }
        : null,
    worstReplayValue: worst ? worst.bookReturn * total : 0,
    lines: p.lines.length,
    onProxy: linesOnProxy,
    proxyLabel: "",
  };

  const topRisk = topOf(sleeveDec.rc);
  return {
    book: {
      kind: book.kind,
      currency: baseOf(input),
      name: book.name,
      totalValue: total,
      asOf: book.asOf,
      notes: book.notes,
      sleeves,
    },
    pricesAsOf: p.pricesAsOf,
    windows: { weeklyFrom: wg[0], weeklyTo: wg[wg.length - 1], weeks: wg.length - 1 },
    answer: {
      totalValue: total,
      worstReplay: worst
        ? { name: worst.episode.name, value: worst.bookReturn * total, pct: worst.bookReturn, ownPct: worst.ownPct }
        : null,
      replay2022: r2022 ? { value: r2022.bookReturn * total, pct: r2022.bookReturn } : null,
      topRisk,
      linesOnProxy,
      proxyThresholdYears: PROXY_THRESHOLD_YEARS,
    },
    sleeves: sleeveRows,
    total: totalRow,
    holdings,
    concentration,
    worstEpisodeName: worst?.episode.name ?? null,
    flags: dedupeFlags(flags),
    generatedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Stress                                                              */
/* ------------------------------------------------------------------ */

export interface ScenarioInput {
  id: string;
  name: string;
  shocks: Record<string, number>;
}

/** USD share of a line's underlying (for the "USD −10%" row). */
export function usdShare(line: BookLine, loaded?: LoadedSeries): { share: number; approx: boolean } {
  if (!line.priceSymbol) return { share: 0, approx: false };
  const inst = instrumentFor(line.ticker ?? line.priceSymbol);
  if (inst.known) return { share: inst.underlying.USD ?? 0, approx: !!inst.underlyingApprox };
  return { share: loaded?.currency === "USD" ? 1 : 0, approx: true };
}

export function computeStress(
  input: EngineInput,
  basis: "own" | "proxy",
  scenarios: ScenarioInput[],
  usdMovePct = -10,
): StressResult {
  const p = prepare(input);
  const { book } = input;
  const total = book.totalValue;
  const weights = p.lines.map((pl) => pl.line.weight);
  const sleeves = book.sleeves;

  const toRow = (
    base: Omit<StressRow, "sleeveValue" | "lines" | "bookValue" | "bookPct" | "valueAtTrough">,
    contrib: number[],
    lineBasis: (Basis | null)[],
  ): StressRow => {
    const sleeveValue: Record<string, number> = Object.fromEntries(sleeves.map((s) => [s, 0]));
    const lines = p.lines.map((pl, k) => {
      const value = contrib[k] * total;
      sleeveValue[pl.line.sleeve] = (sleeveValue[pl.line.sleeve] ?? 0) + value;
      return {
        key: pl.line.key,
        label: pl.line.label,
        ticker: pl.line.ticker,
        sleeve: pl.line.sleeve,
        weight: pl.line.weight,
        value,
        basis: lineBasis[k],
      };
    });
    const pct = contrib.reduce((a, b) => a + b, 0);
    return { ...base, sleeveValue, lines, bookValue: pct * total, bookPct: pct, valueAtTrough: total * (1 + pct) };
  };

  const rows: StressRow[] = EPISODES.map((ep) => {
    const r = replayEpisode(p, weights, ep, basis);
    return toRow(
      {
        id: ep.id,
        kind: "episode",
        name: ep.name,
        window: { from: ep.from, to: ep.to },
        entryDate: r.entryDate,
        troughDate: r.troughDate,
        ownPct: r.ownPct,
        heldFlat: r.heldFlat,
      },
      r.contrib,
      r.basis,
    );
  });

  for (const sc of scenarios) {
    const contrib = sleeveShock(
      p.lines.map((pl) => ({ sleeve: pl.line.sleeve, weight: pl.line.weight })),
      sc.shocks,
    );
    rows.push(
      toRow(
        {
          id: sc.id,
          kind: "hypothetical",
          name: sc.name,
          window: null,
          entryDate: null,
          troughDate: null,
          ownPct: null,
          heldFlat: [],
          shocks: sc.shocks,
        },
        contrib,
        p.lines.map(() => null),
      ),
    );
  }

  // A USD base cannot move against itself: no currency row then.
  const showUsd = baseOf(input) !== "USD";
  const shares = p.lines.map((pl) => usdShare(pl.line, pl.line.priceSymbol ? input.series.get(pl.line.priceSymbol) : undefined));
  const approxLines = p.lines.filter((_, k) => shares[k].approx && shares[k].share > 0).map((pl) => pl.line.label);
  if (showUsd) rows.push(
    toRow(
      {
        id: "usd",
        kind: "currency",
        name: `USD ${usdMovePct}% vs ${baseOf(input)}`,
        window: null,
        entryDate: null,
        troughDate: null,
        ownPct: null,
        heldFlat: [],
        approxNote: approxLines.length
          ? `Other currencies unchanged vs ${baseOf(input)}. USD share approximate for: ${approxLines.join(", ")}.`
          : `Other currencies unchanged vs ${baseOf(input)}.`,
      },
      currencyShock(
        p.lines.map((pl, k) => ({ weight: pl.line.weight, usdShare: shares[k].share })),
        usdMovePct,
      ),
      p.lines.map(() => null),
    ),
  );

  const episodes = rows.filter((r) => r.kind === "episode");
  const worst = episodes.reduce<StressRow | null>((a, r) => (!a || r.bookValue < a.bookValue ? r : a), null);
  const recent = episodes.reduce<StressRow | null>((a, r) => (!a || (r.window!.to > a.window!.to) ? r : a), null);
  return {
    book: {
      kind: book.kind,
      currency: baseOf(input),
      name: book.name,
      totalValue: total,
      asOf: book.asOf,
      notes: book.notes,
      sleeves,
    },
    basis,
    pricesAsOf: p.pricesAsOf,
    rows,
    answer: {
      worst: worst ? { name: worst.name, value: worst.bookValue, pct: worst.bookPct } : null,
      recent: recent ? { name: recent.name, value: recent.bookValue, pct: recent.bookPct } : null,
    },
    flags: p.flags,
    generatedAt: new Date().toISOString(),
  };
}

