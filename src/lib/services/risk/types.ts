/** Response shapes shared by the risk API routes and pages. No runtime code —
 * safe to import from client components. Fractions, not percents. */

export type Basis = "own" | "proxy" | "cash" | "flat" | "missing";

export interface Dated<T> {
  value: T;
  basis: Basis;
}

export interface DataFlag {
  symbol: string;
  message: string;
}

export interface HoldingRow {
  key: string;
  ticker: string | null;
  label: string;
  sleeve: string;
  value: number;
  weight: number;
  aliasNote?: string;
  valuation?: {
    shares: number;
    source: "latest close" | "mirror price" | "cost basis";
    priceDate: string | null;
    mirrorAsOf: string;
    accounts: string[];
  };
  maxDd: Dated<{
    dd: number;
    peakDate: string;
    troughDate: string;
    recovered: boolean;
    recoveryDate: string | null;
    underwaterYears: number;
  } | null>;
  currentDd: Dated<{ dd: number; athDate: string } | null>;
  worst5y: Dated<{ total: number; perYear: number; startDate: string; endDate: string } | null>;
  vol1y: Dated<number | null>;
  betaMsciw: Dated<number | null>;
  betaSpx: Dated<number | null>;
  riskShare: number;
  riskBasis: Basis;
  replay2022Value: number | null;
  replay2022Basis: Basis;
  nextEvent: {
    kind: "earnings" | "ex-div";
    date: string;
    estimate: boolean | null;
  } | null;
  ownYears: number;
  ownFrom: string | null;
  proxyLabel: string;
  /** Columns computed on the sleeve proxy for this line. */
  proxyColumns: string[];
  dataNotes: string[];
}

export interface SleeveRow {
  sleeve: string;
  value: number;
  weight: number;
  riskShare: number;
  maxDd: {
    dd: number;
    peakDate: string;
    troughDate: string;
    recovered: boolean;
    underwaterYears: number;
    since: string;
  } | null;
  worstReplayValue: number;
  lines: number;
  onProxy: number;
  proxyLabel: string;
}

export interface ConcentrationRow {
  level: string;
  effectiveByWeight: number;
  effectiveByRisk: number;
  dr2: number;
  bookVol: number;
  /** Risk share of the top-risk sleeve under this basis. */
  topSleeve: { sleeve: string; weight: number; riskShare: number } | null;
}

export interface RiskSheet {
  book: {
    kind: "actual";
    /** Currency of every amount in the result: the user's base currency. */
    currency: string;
    name: string;
    totalValue: number;
    asOf: string;
    notes: string[];
    sleeves: string[];
  };
  pricesAsOf: string | null;
  windows: { weeklyFrom: string; weeklyTo: string; weeks: number };
  answer: {
    totalValue: number;
    worstReplay: { name: string; value: number; pct: number; ownPct: number } | null;
    replay2022: { value: number; pct: number } | null;
    topRisk: { sleeve: string; weight: number; riskShare: number } | null;
    linesOnProxy: number;
    proxyThresholdYears: number;
  };
  sleeves: SleeveRow[];
  total: SleeveRow;
  holdings: HoldingRow[];
  concentration: ConcentrationRow[];
  worstEpisodeName: string | null;
  flags: DataFlag[];
  generatedAt: string;
}

export interface StressLine {
  key: string;
  label: string;
  ticker: string | null;
  sleeve: string;
  weight: number;
  value: number;
  basis: Basis | null;
}

export interface StressRow {
  id: string;
  kind: "episode" | "hypothetical" | "currency";
  name: string;
  window: { from: string; to: string } | null;
  entryDate: string | null;
  troughDate: string | null;
  bookValue: number;
  bookPct: number;
  valueAtTrough: number;
  sleeveValue: Record<string, number>;
  /** Share of book value on own history (cash counted as exact); null for hypotheticals. */
  ownPct: number | null;
  heldFlat: string[];
  shocks?: Record<string, number>;
  approxNote?: string;
  lines: StressLine[];
}

export interface StressResult {
  book: RiskSheet["book"];
  basis: "own" | "proxy";
  pricesAsOf: string | null;
  rows: StressRow[];
  answer: {
    worst: { name: string; value: number; pct: number } | null;
    recent: { name: string; value: number; pct: number } | null;
  };
  flags: DataFlag[];
  generatedAt: string;
}

export interface RefreshStatus {
  state: "idle" | "running" | "done" | "error";
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  done: number;
  current: string | null;
  skipped: number;
  failures: { item: string; error: string }[];
  notes?: string[];
}

export interface DataState {
  missing: string[];
  failed: { symbol: string; error: string | null }[];
  stale: string[];
  refreshedAt: string | null;
  oldest: string | null;
}

/** GET /api/risk/sheet | /api/risk/stress envelope when the data is not there yet. */
export interface PendingPayload {
  pending: true;
  reason: "no_book" | "backfilling";
  data: DataState | null;
  refresh: RefreshStatus;
}
