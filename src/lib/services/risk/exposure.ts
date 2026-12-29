/** Exposure view — what the book owns once each ETF is opened up. Pure.
 *
 * Look-through uses Yahoo's top-10 holdings + sector weights per fund. Only the
 * top ten are named; the rest of each fund is one "other constituents" row,
 * split by sector (net of the named ten) for the theme matrix. Themes are our
 * own map: Alphabet and Meta count as technology even though Yahoo files them
 * under communication services. Facts only. */

import type { BookLine } from "./book";
import {
  ISSUER_ALIASES,
  TOP_SECTOR,
  THEMES,
  canonicalTicker,
  instrumentFor,
} from "./instruments";

export interface LookRow {
  etf: string;
  kind: string;
  holding: string;
  name: string | null;
  weight: number;
  asOf: Date | string;
}

export const T_TECH_REST = "Tech (rest of index)";
export const T_OTHER_EQ = "Other equities";
export const TECH_THEMES = [THEMES.T_TECH, T_TECH_REST];
export const THEME_ORDER = [
  THEMES.T_TECH,
  T_TECH_REST,
  THEMES.T_CONSUMER,
  THEMES.T_FIN,
  THEMES.T_HEALTH,
  THEMES.T_ENERGY,
  T_OTHER_EQ,
  THEMES.T_BROAD,
  THEMES.T_GOLD,
  THEMES.T_CRYPTO,
  THEMES.T_BONDS,
  THEMES.T_CASH,
  "Other",
];

export interface IssuerRow {
  key: string;
  name: string;
  kind: "issuer" | "fund-rest" | "asset" | "cash";
  directValue: number;
  viaValue: Record<string, number>;
  totalValue: number;
  totalPct: number;
  theme: string;
  currency: string;
  note?: string;
}

export interface CurrencyRow {
  currency: string;
  label: string;
  value: number;
  pct: number;
  usdMoveValue: number;
  contributors: { label: string; value: number }[];
  approx: boolean;
}

export interface ExposureResult {
  totalValue: number;
  etfs: { symbol: string; label: string; value: number; asOf: string | null; top10Weight: number; covered: boolean }[];
  issuers: IssuerRow[];
  themeMatrix: { themes: string[]; sleeves: string[]; cells: Record<string, Record<string, number>>; themeTotals: Record<string, number>; sleeveTotals: Record<string, number> };
  /** Currency of every amount: the user's base currency. */
  currency: string;
  currencies: CurrencyRow[];
  usdMovePct: number;
  footer: { hhi: number; effective: number; top1: number; top5: number; top10: number; top1Name: string | null };
  answer: {
    top10Pct: number;
    lookthrough: { key: string; name: string; totalPct: number; directPct: number; viaPct: number } | null;
    techPct: number;
    coreTechPp: number;
    usdPct: number;
  };
  flags: string[];
}

export interface ExposureInput {
  lines: BookLine[];
  lookthrough: LookRow[];
  usdMovePct?: number;
  /** The currency the line values are in; euro when left out. */
  base?: string;
}

function issuerKey(sym: string): { key: string; name: string | null } {
  const up = sym.toUpperCase();
  const a = ISSUER_ALIASES[up];
  return a ? { key: a.key, name: a.name } : { key: canonicalTicker(up), name: null };
}

function currencyOfListing(sym: string): string {
  const m = /\.([A-Z]{1,3})$/.exec(sym);
  if (!m) return "USD";
  const map: Record<string, string> = { TW: "TWD", KS: "KRW", L: "GBP", DE: "EUR", PA: "EUR", AS: "EUR", MI: "EUR", T: "JPY", SW: "CHF", HK: "HKD", TO: "CAD" };
  return map[m[1]] ?? "OTHER";
}

function themeOfIssuer(key: string): string {
  const inst = instrumentFor(key);
  if (inst.known) return inst.theme;
  const sector = TOP_SECTOR[key];
  if (sector === "technology") return T_TECH_REST;
  return T_OTHER_EQ;
}

function mainCurrency(u: Record<string, number>): string {
  const e = Object.entries(u).sort((a, b) => b[1] - a[1]);
  if (e.length === 1) return e[0][0];
  return e.map(([c, w]) => `${c} ${Math.round(w * 100)}%`).join(" / ");
}

export function computeExposure(input: ExposureInput): ExposureResult {
  const base = input.base ?? "EUR";
  // A USD base cannot move against itself, so the "USD moves" effect only exists for other bases.
  const usdMovePct = base === "USD" ? 0 : (input.usdMovePct ?? -10);
  const total = input.lines.reduce((a, l) => a + l.value, 0);
  const flags: string[] = [];
  const byEtf = new Map<string, LookRow[]>();
  for (const r of input.lookthrough) {
    const list = byEtf.get(r.etf) ?? [];
    list.push(r);
    byEtf.set(r.etf, list);
  }

  const issuers = new Map<string, IssuerRow>();
  const add = (key: string, init: () => Omit<IssuerRow, "directValue" | "viaValue" | "totalValue" | "totalPct">, direct: number, via?: { etf: string; value: number }) => {
    let row = issuers.get(key);
    if (!row) {
      row = { ...init(), directValue: 0, viaValue: {}, totalValue: 0, totalPct: 0 };
      issuers.set(key, row);
    }
    row.directValue += direct;
    if (via) row.viaValue[via.etf] = (row.viaValue[via.etf] ?? 0) + via.value;
    row.totalValue += direct + (via?.value ?? 0);
  };

  const sleeves: string[] = [];
  const cells: Record<string, Record<string, number>> = {};
  const addCell = (theme: string, sleeve: string, value: number) => {
    if (!sleeves.includes(sleeve)) sleeves.push(sleeve);
    cells[theme] = cells[theme] ?? {};
    cells[theme][sleeve] = (cells[theme][sleeve] ?? 0) + value;
  };

  const etfs: ExposureResult["etfs"] = [];
  let coreTech = 0;

  for (const l of input.lines) {
    if (!sleeves.includes(l.sleeve)) sleeves.push(l.sleeve);
    if (!l.priceSymbol || !l.ticker) {
      add(`CASH:${base}`, () => ({ key: `CASH:${base}`, name: `${base} cash`, kind: "cash", theme: THEMES.T_CASH, currency: base }), l.value);
      addCell(THEMES.T_CASH, l.sleeve, l.value);
      continue;
    }
    const inst = instrumentFor(l.ticker);
    const look = inst.lookthrough ? byEtf.get(l.priceSymbol) : undefined;
    if (look && look.some((r) => r.kind === "holding")) {
      const holdings = look.filter((r) => r.kind === "holding");
      const sectors = look.filter((r) => r.kind === "sector");
      const top10 = holdings.reduce((a, r) => a + r.weight, 0);
      etfs.push({
        symbol: l.priceSymbol,
        label: l.label,
        value: l.value,
        asOf: holdings[0]?.asOf ? new Date(holdings[0].asOf).toISOString() : null,
        top10Weight: top10,
        covered: true,
      });
      const namedSector: Record<string, number> = {};
      for (const h of holdings) {
        const { key, name } = issuerKey(h.holding);
        const value = l.value * h.weight;
        const hi = instrumentFor(key);
        add(
          key,
          () => ({
            key,
            name: name ?? h.name ?? key,
            kind: "issuer",
            theme: themeOfIssuer(key),
            currency: hi.known ? mainCurrency(hi.underlying) : currencyOfListing(h.holding),
          }),
          0,
          { etf: l.priceSymbol, value },
        );
        addCell(themeOfIssuer(key), l.sleeve, value);
        const sec = TOP_SECTOR[h.holding.toUpperCase()] ?? TOP_SECTOR[key];
        if (sec) namedSector[sec] = (namedSector[sec] ?? 0) + h.weight;
        else flags.push(`${h.holding} (in ${l.priceSymbol}): sector unknown — not netted out of the fund's sector split`);
      }
      const rest = Math.max(0, 1 - top10);
      const restValue = l.value * rest;
      add(
        `REST:${l.priceSymbol}`,
        () => ({
          key: `REST:${l.priceSymbol}`,
          name: `Other constituents · ${l.priceSymbol}`,
          kind: "fund-rest",
          theme: "mixed",
          currency: mainCurrency(inst.underlying),
          note: `${Math.round(rest * 100)}% of the fund outside its top ten`,
        }),
        0,
        { etf: l.priceSymbol, value: restValue },
      );
      // Sector split of the rest, net of the named ten, rescaled to the rest's size.
      const restSec: Record<string, number> = {};
      let s = 0;
      for (const r of sectors) {
        const v = Math.max(0, r.weight - (namedSector[r.holding] ?? 0));
        restSec[r.holding] = v;
        s += v;
      }
      if (s > 0) {
        for (const [sec, v] of Object.entries(restSec)) addCell(sec === "technology" ? T_TECH_REST : T_OTHER_EQ, l.sleeve, (restValue * v) / s);
      } else {
        addCell(T_OTHER_EQ, l.sleeve, restValue);
        flags.push(`${l.priceSymbol}: no sector weights — its rest is counted as other equities`);
      }
      const techW = sectors.find((r) => r.holding === "technology")?.weight ?? 0;
      if (/index/i.test(l.sleeve)) coreTech += l.value * techW;
      continue;
    }
    if (inst.lookthrough) {
      flags.push(`${l.priceSymbol}: no look-through data yet — counted as one line`);
      etfs.push({ symbol: l.priceSymbol, label: l.label, value: l.value, asOf: null, top10Weight: 0, covered: false });
    }
    const { key, name } = issuerKey(l.ticker);
    add(
      key,
      () => ({
        key,
        name: name ?? l.label,
        kind: inst.kind === "equity" ? "issuer" : "asset",
        theme: inst.theme,
        currency: mainCurrency(inst.underlying),
      }),
      l.value,
    );
    addCell(inst.theme, l.sleeve, l.value);
  }

  const rows = [...issuers.values()].map((r) => ({ ...r, totalPct: total ? r.totalValue / total : 0 }));
  rows.sort((a, b) => b.totalValue - a.totalValue);

  // Concentration over named exposures; fund remainders and cash count as fully spread.
  const named = rows.filter((r) => r.kind !== "fund-rest" && r.kind !== "cash");
  const hhi = named.reduce((a, r) => a + r.totalPct ** 2, 0);
  const topN = (n: number) => named.slice(0, n).reduce((a, r) => a + r.totalPct, 0);

  // Theme matrix.
  const themes = THEME_ORDER.filter((t) => cells[t]);
  for (const t of Object.keys(cells)) if (!themes.includes(t)) themes.push(t);
  const themeTotals: Record<string, number> = {};
  const sleeveTotals: Record<string, number> = {};
  for (const t of themes)
    for (const sl of sleeves) {
      const v = cells[t]?.[sl] ?? 0;
      themeTotals[t] = (themeTotals[t] ?? 0) + v;
      sleeveTotals[sl] = (sleeveTotals[sl] ?? 0) + v;
    }
  const tech = TECH_THEMES.reduce((a, t) => a + (themeTotals[t] ?? 0), 0);

  // Currency by underlying (fund splits from the registry; approximations flagged).
  const cur = new Map<string, CurrencyRow>();
  for (const l of input.lines) {
    const inst = l.ticker ? instrumentFor(l.ticker) : null;
    const u = inst ? inst.underlying : { [base]: 1 };
    for (const [c, w] of Object.entries(u)) {
      const value = l.value * w;
      const row = cur.get(c) ?? {
        currency: c,
        label:
          c === "OTHER"
            ? "Not US dollar: listings elsewhere and the non-US part of global funds (approx.)"
            : c === "USD"
              ? "US dollar (incl. gold, commodities and crypto, priced in USD)"
              : c,
        value: 0,
        pct: 0,
        usdMoveValue: 0,
        contributors: [],
        approx: false,
      };
      row.value += value;
      if (inst?.underlyingApprox) row.approx = true;
      row.contributors.push({ label: l.ticker ?? l.label, value });
      cur.set(c, row);
    }
  }
  const currencies = [...cur.values()]
    .map((r) => {
      const merged = new Map<string, number>();
      for (const c of r.contributors) merged.set(c.label, (merged.get(c.label) ?? 0) + c.value);
      return {
        ...r,
        pct: total ? r.value / total : 0,
        usdMoveValue: r.currency === "USD" ? (r.value * usdMovePct) / 100 : 0,
        contributors: [...merged.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
      };
    })
    .sort((a, b) => b.value - a.value);

  // Answer: the issuer whose weight grows most through the funds.
  let look: ExposureResult["answer"]["lookthrough"] = null;
  for (const r of rows) {
    if (r.kind !== "issuer") continue;
    const via = Object.values(r.viaValue).reduce((a, b) => a + b, 0);
    if (!look || via / (total || 1) > look.viaPct) {
      look = { key: r.key, name: r.name, totalPct: r.totalPct, directPct: r.directValue / (total || 1), viaPct: via / (total || 1) };
    }
  }
  if (look && look.viaPct === 0) look = null;

  return {
    totalValue: total,
    etfs,
    issuers: rows,
    themeMatrix: { themes, sleeves, cells, themeTotals, sleeveTotals },
    currency: base,
    currencies,
    usdMovePct,
    footer: {
      hhi,
      effective: hhi > 0 ? 1 / hhi : 0,
      top1: topN(1),
      top5: topN(5),
      top10: topN(10),
      top1Name: named[0]?.key ?? null,
    },
    answer: {
      top10Pct: topN(10),
      lookthrough: look,
      techPct: total ? tech / total : 0,
      coreTechPp: total ? coreTech / total : 0,
      usdPct: total ? (cur.get("USD")?.value ?? 0) / total : 0,
    },
    flags: [...new Set(flags)],
  };
}
