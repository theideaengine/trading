/**
 * Read-only broker sync.
 *
 *  - Trading 212 (Invest account) via the public REST API — live positions + cash.
 *    The key is created with read permissions only; this module only ever issues GETs.
 *  - IBKR via the Flex Web Service — an end-of-day Activity report (positions,
 *    cash, executions). Flex tokens can only download reports.
 *
 * Credentials come from env (T212 key/secret, IBKR Flex token/query id), injected
 * by docker-compose from files that live outside the repo.
 */

import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/formatCurrency";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { getRate } from "@/lib/services/forex";

const UA = "trading-desk/1.0";
const FLEX_BASE =
  "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService";

// ─── Types ──────────────────────────────────────────────────────────────

export interface SyncedPosition {
  ticker: string;
  shares: number;
  avgCost: number;
  currency: string;
  currentPrice: number | null;
  marketValue: number | null; // in account currency
  unrealizedPnl: number | null; // in account currency
}

export interface SyncedLot {
  closeTradeId: string;
  ticker: string;
  shares: number;
  closeDate: Date;
  closePrice: number;
  closeFees: number;
  realizedGain: number; // in account currency
}

/** One execution, written to `trades` with id = `ibkr:<tradeID>` (idempotent upsert). */
export interface SyncedTrade {
  id: string;
  ticker: string;
  side: "BUY" | "SELL";
  shares: number;
  price: number;
  fees: number; // trade currency
  currency: string;
  executedAt: Date;
}

/** An external deposit (+) / withdrawal (−). `flowsInBase` converts it to the user's base currency before it is stored. */
export interface SyncedFlow {
  externalId: string;
  date: Date;
  amount: number;
  /** Currency of `amount`; missing = the account currency. */
  currency?: string;
  note: string | null;
}

/**
 * A paid dividend, written to `dividends` with id = `t212div:<reference>` (idempotent upsert).
 * T212 reports only what was booked to the account (account currency, after withholding) plus a gross
 * rate in the instrument currency, so the row is in the account currency: net = gross = the booked amount, WHT 0, grossRate =
 * net ÷ shares; ex date = pay date (the API has no ex date).
 */
export interface SyncedDividend {
  id: string;
  ticker: string;
  exDate: Date;
  payDate: Date;
  shares: number;
  grossRate: number;
  grossAmount: number;
  withholdingTax: number;
  netAmount: number;
  currency: string;
}

export interface BrokerSnapshot {
  accountId: string | null;
  cash: number;
  accountValue: number;
  currency: string;
  asOf: string; // ISO date the data describes
  positions: SyncedPosition[];
  lots: SyncedLot[];
  trades: SyncedTrade[];
  flows: SyncedFlow[];
  /** T212 only; IBKR dividends are not pulled. */
  dividends?: SyncedDividend[];
  /** Non-fatal notes (e.g. a missing permission for the cash history). */
  notes?: string[];
}

export interface SyncResult {
  broker: "T212" | "IBKR";
  ok: boolean;
  message: string;
  asOf?: string;
  positions?: number;
  lotsAdded?: number;
  tradesWritten?: number;
  flowsAdded?: number;
  dividendsWritten?: number;
  accountValue?: number;
}

// ─── Trading 212 ────────────────────────────────────────────────────────

interface T212Summary {
  currency?: string;
  totalValue?: number;
  cash?: { availableToTrade?: number };
  investments?: { currentValue?: number };
}

interface T212Position {
  instrument?: { ticker?: string; currency?: string };
  ticker?: string;
  quantity?: number;
  averagePricePaid?: number;
  averagePrice?: number;
  currentPrice?: number;
  walletImpact?: {
    currentValue?: number;
    unrealizedProfitLoss?: number;
  };
}

/** "AMD_US_EQ" → "AMD", "ASMLa_EQ" → "ASML", "VUSAd_EQ" → "VUSA". */
export function t212Symbol(t212Ticker: string): string {
  const base = t212Ticker.split("_")[0];
  return base.replace(/[a-z]+$/, "");
}

export function mapT212(
  summary: T212Summary,
  positions: T212Position[],
  asOf: Date,
): BrokerSnapshot {
  return {
    accountId: null,
    cash: summary.cash?.availableToTrade ?? 0,
    accountValue: summary.totalValue ?? 0,
    currency: summary.currency ?? "EUR",
    asOf: asOf.toISOString(),
    lots: [],
    trades: [],
    flows: [],
    positions: positions
      .filter((p) => (p.quantity ?? 0) > 0)
      .map((p) => ({
        ticker: t212Symbol(p.instrument?.ticker ?? p.ticker ?? "?"),
        shares: p.quantity ?? 0,
        avgCost: p.averagePricePaid ?? p.averagePrice ?? 0,
        currency: p.instrument?.currency ?? "USD",
        currentPrice: p.currentPrice ?? null,
        marketValue: p.walletImpact?.currentValue ?? null,
        unrealizedPnl: p.walletImpact?.unrealizedProfitLoss ?? null,
      })),
  };
}

async function t212Get<T>(path: string, auth: string): Promise<T> {
  const res = await fetch(`https://live.trading212.com/api/v0${path}`, {
    headers: { Authorization: auth, "User-Agent": UA },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error("Trading 212 rejected the API key (check key + secret).");
  }
  if (!res.ok) throw new Error(`Trading 212 ${path} failed: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchT212(): Promise<BrokerSnapshot> {
  const key = process.env.TRADING212_API_KEY;
  const secret = process.env.TRADING212_API_SECRET;
  if (!key || !secret) throw new Error("Trading 212 API key not configured.");
  const auth = "Basic " + Buffer.from(`${key}:${secret}`).toString("base64");
  const [summary, positions] = await Promise.all([
    t212Get<T212Summary>("/equity/account/summary", auth),
    t212Get<T212Position[]>("/equity/positions", auth),
  ]);
  const snap = mapT212(summary, positions, new Date());
  // Deposits/withdrawals for XIRR. Best effort: the key may lack the history
  // permission, and the endpoint is rate-limited — a failure never fails the sync.
  const notes: string[] = [];
  try {
    snap.flows = await fetchT212Flows(auth);
  } catch (e) {
    notes.push(`T212 cash history skipped: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Executed orders + paid dividends — without them a synced book would have no trades
  // and no dividends, because only the cash history is pulled. Read-only GETs, same best effort.
  try {
    snap.trades = mapT212Orders(await t212Paged<T212HistoricalOrder>("/equity/history/orders?limit=50", "orders", auth, notes));
  } catch (e) {
    notes.push(`T212 order history skipped: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    snap.dividends = mapT212Dividends(
      await t212Paged<T212Dividend>("/equity/history/dividends?limit=50", "dividends", auth, notes),
      snap.currency,
    );
  } catch (e) {
    notes.push(`T212 dividend history skipped: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (notes.length) snap.notes = notes;
  return snap;
}

/**
 * Follow `nextPagePath` through a T212 history list. Bounded (`maxPages` × 50 items) — the
 * history endpoints allow 20 requests / minute per account.
 * Only a relative path on the same endpoint is followed, never an absolute URL from the body.
 */
async function t212Paged<T>(
  first: string,
  list: "orders" | "dividends",
  auth: string,
  notes: string[],
  maxPages = 15,
): Promise<T[]> {
  const items: T[] = [];
  const allowed = new RegExp(`^/api/v0/equity/history/${list}\\?[\\w=&%:.-]*$`);
  let path: string | null = first;
  let page = 0;
  for (; page < maxPages && path; page++) {
    const body: { items?: T[]; nextPagePath?: string | null } = await t212Get(path, auth);
    items.push(...(body.items ?? []));
    const next: string | null = body.nextPagePath ?? null;
    path = next && allowed.test(next) ? next.replace(/^\/api\/v0/, "") : null;
  }
  // A long history can fill every page — say so when the history is cut off.
  if (path) notes.push(`T212 ${list}: stopped after ${page} pages — older ${list} not fetched`);
  return items;
}

interface T212Tax {
  name?: string;
  quantity?: number;
  currency?: string;
}

interface T212HistoricalOrder {
  order?: {
    id?: number;
    ticker?: string;
    side?: string;
    status?: string;
    instrument?: { ticker?: string; currency?: string };
  };
  fill?: {
    id?: number;
    quantity?: number;
    price?: number;
    type?: string;
    filledAt?: string;
    walletImpact?: { currency?: string; fxRate?: number; taxes?: T212Tax[] };
  };
}

/**
 * Executed T212 orders → `trades` rows, id `t212:<order id>` (the same id the lots'
 * `close_trade_id` uses). Only real TRADE fills of FILLED / PARTIALLY_FILLED
 * orders; splits, stock distributions etc. are not executions. Sells carry a negative fill
 * quantity — shares are stored positive with the side. Price stays in the instrument currency;
 * the fees (account currency) are converted into it with the fill's `fxRate`
 * (instrument units per account unit, e.g. 1.1 dollars per euro).
 */
export function mapT212Orders(items: T212HistoricalOrder[]): SyncedTrade[] {
  // One order can come back as several items, one per fill (for example a sell of 15.5
  // as 8.7 + 6.8). They share the order id,
  // so they are merged into ONE trade: shares summed, price volume-weighted, fees summed,
  // time = the last fill. Writing them one by one let the last fill overwrite the others.
  const byOrder = new Map<string, SyncedTrade & { notional: number }>();
  for (const t of mapT212Fills(items)) {
    const seen = byOrder.get(t.id);
    if (!seen) {
      byOrder.set(t.id, { ...t, notional: t.shares * t.price });
      continue;
    }
    seen.shares += t.shares;
    seen.notional += t.shares * t.price;
    seen.fees = Math.round((seen.fees + t.fees) * 10_000) / 10_000;
    if (t.executedAt > seen.executedAt) seen.executedAt = t.executedAt;
  }
  return [...byOrder.values()].map(({ notional, ...t }) => ({
    ...t,
    shares: Math.round(t.shares * 1e8) / 1e8,
    price: Math.round((notional / t.shares) * 1e6) / 1e6,
  }));
}

function mapT212Fills(items: T212HistoricalOrder[]): SyncedTrade[] {
  const out: SyncedTrade[] = [];
  for (const { order, fill } of items) {
    if (!order || !fill || order.id == null) continue;
    if (order.status !== "FILLED" && order.status !== "PARTIALLY_FILLED") continue;
    if ((fill.type ?? "TRADE") !== "TRADE") continue;
    const side = order.side === "BUY" || order.side === "SELL" ? order.side : null;
    const shares = Math.abs(Number(fill.quantity));
    const price = Number(fill.price);
    const at = new Date(fill.filledAt ?? "");
    if (!side || !Number.isFinite(shares) || shares === 0 || !Number.isFinite(price) || !Number.isFinite(at.getTime())) continue;
    const currency = order.instrument?.currency ?? "EUR";
    const wallet = fill.walletImpact;
    const feeAccount = (wallet?.taxes ?? []).reduce((s, t) => s + Math.abs(Number(t.quantity) || 0), 0);
    const fx = Number(wallet?.fxRate);
    const sameCcy = !wallet?.currency || wallet.currency === currency;
    const fees = sameCcy ? feeAccount : Number.isFinite(fx) && fx > 0 ? feeAccount * fx : 0;
    out.push({
      id: `t212:${order.id}`,
      ticker: t212Symbol(order.instrument?.ticker ?? order.ticker ?? "?"),
      side,
      shares,
      price,
      fees: Math.round(fees * 10_000) / 10_000,
      currency,
      executedAt: at,
    });
  }
  return out;
}

interface T212Dividend {
  ticker?: string;
  instrument?: { ticker?: string };
  reference?: string;
  quantity?: number;
  /** In the account's primary currency, which `currency` names. */
  amount?: number;
  currency?: string;
  paidOn?: string;
}

/** Paid T212 dividends → `dividends` rows in the account currency (see `SyncedDividend`). */
export function mapT212Dividends(items: T212Dividend[], accountCurrency: string): SyncedDividend[] {
  const out: SyncedDividend[] = [];
  for (const d of items) {
    const amount = Number(d.amount);
    const shares = Math.abs(Number(d.quantity));
    const paid = new Date(d.paidOn ?? "");
    if (!d.reference || !Number.isFinite(amount) || amount === 0 || !Number.isFinite(paid.getTime())) continue;
    const okShares = Number.isFinite(shares) ? shares : 0;
    out.push({
      id: `t212div:${d.reference}`,
      ticker: t212Symbol(d.instrument?.ticker ?? d.ticker ?? "?"),
      exDate: paid,
      payDate: paid,
      shares: okShares,
      grossRate: okShares > 0 ? Math.round((amount / okShares) * 1_000_000) / 1_000_000 : 0,
      grossAmount: amount,
      withholdingTax: 0,
      netAmount: amount,
      currency: d.currency || accountCurrency,
    });
  }
  return out;
}

interface T212Transaction {
  type?: string;
  amount?: number;
  /** Currency of this transaction; it can differ from the account's. */
  currency?: string;
  reference?: string;
  dateTime?: string;
}

/** DEPOSIT → +, WITHDRAW → −; fees/transfers are not external flows. */
export function mapT212Flows(items: T212Transaction[]): SyncedFlow[] {
  const out: SyncedFlow[] = [];
  for (const t of items) {
    const type = (t.type ?? "").toUpperCase();
    if (type !== "DEPOSIT" && type !== "WITHDRAW") continue;
    const amt = Math.abs(Number(t.amount));
    const at = new Date(t.dateTime ?? "");
    if (!t.reference || !Number.isFinite(amt) || amt === 0 || !Number.isFinite(at.getTime())) continue;
    out.push({
      externalId: `t212:${t.reference}`,
      date: new Date(`${at.toISOString().slice(0, 10)}T00:00:00Z`),
      amount: type === "DEPOSIT" ? amt : -amt,
      ...(t.currency ? { currency: t.currency } : {}),
      note: type === "DEPOSIT" ? "T212 deposit" : "T212 withdrawal",
    });
  }
  return out;
}

async function fetchT212Flows(auth: string): Promise<SyncedFlow[]> {
  const items: T212Transaction[] = [];
  let path: string | null = "/equity/history/transactions?limit=50";
  // Bounded: 5 pages × 50 = the last 250 cash events.
  for (let page = 0; page < 5 && path; page++) {
    const body: { items?: T212Transaction[]; nextPagePath?: string | null } = await t212Get(path, auth);
    items.push(...(body.items ?? []));
    const next: string | null = body.nextPagePath ?? null;
    // Only follow a relative path on the same API (never an absolute URL from the body).
    path = next && /^\/api\/v0\/equity\/history\/transactions\?[\w=&%:.-]*$/.test(next) ? next.replace(/^\/api\/v0/, "") : null;
  }
  return mapT212Flows(items);
}

// ─── IBKR Flex ──────────────────────────────────────────────────────────

type Attrs = Record<string, string>;

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

/** Every <tag …/> or <tag …> element's attributes. Flex reports carry all data as attributes. */
export function flexElements(body: string, tag: string): Attrs[] {
  const out: Attrs[] = [];
  const el = new RegExp(`<${tag}\\s([^>]*?)\\/?>`, "g");
  for (const m of body.matchAll(el)) {
    const attrs: Attrs = {};
    for (const a of m[1].matchAll(/([\w:]+)="([^"]*)"/g)) {
      attrs[a[1]] = a[2].replace(/&(amp|lt|gt|quot|apos);/g, (e) => XML_ENTITIES[e]);
    }
    out.push(attrs);
  }
  return out;
}

const num = (v: unknown): number => {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

/** Flex dates come as yyyyMMdd (optionally ";HHmmss"). */
export function flexDate(v: string): Date {
  const d = v.slice(0, 8);
  return new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`);
}

const BASE_ROW = "BASE_SUMMARY";

/**
 * The currency IBKR keeps the account in. The Account Information section names it. Without that
 * section it follows from the numbers: a row whose rate to the base currency is exactly 1, or the
 * one currency whose cash equals the base-currency summary. Null when the report does not say.
 */
export function flexAccountCurrency(body: string): string | null {
  const named = flexElements(body, "AccountInformation")[0]?.currency;
  if (named) return named;
  const only = (found: string[]) => (new Set(found).size === 1 ? found[0] : null);
  const rated = ["OpenPosition", "Trade", "CashTransaction"]
    .flatMap((tag) => flexElements(body, tag))
    .filter((r) => r.currency && r.currency !== BASE_ROW && num(r.fxRateToBase) === 1);
  const byRate = only(rated.map((r) => r.currency));
  if (byRate) return byRate;
  const cash = flexElements(body, "CashReportCurrency");
  const total = num(cash.find((c) => c.currency === BASE_ROW)?.endingCash);
  if (total === 0) return null;
  return only(cash.filter((c) => c.currency !== BASE_ROW && num(c.endingCash) === total).map((c) => c.currency));
}

export function parseFlexStatement(body: string): BrokerSnapshot {
  const stmt = flexElements(body, "FlexStatement")[0];
  if (!stmt) throw new Error("IBKR Flex report has no statement.");

  const known = flexAccountCurrency(body);
  const currency = known ?? "EUR";
  const notes = known
    ? []
    : ["the report does not name the account currency, euro assumed: add the Account Information section to the Flex query"];
  // Units of the account currency per 1 unit of the row's currency. A missing rate stops the sync:
  // counting dollars as euros would be worse than no numbers.
  const toAccount = (row: Attrs): number => {
    if (!row.currency || row.currency === currency) return 1;
    const fx = num(row.fxRateToBase);
    if (fx > 0) return fx;
    throw new Error(
      `IBKR Flex report has no rate from ${row.currency} to ${currency}: add the "FX Rate to Base" field to every section of the Flex query.`,
    );
  };

  const cashRows = flexElements(body, "CashReportCurrency");
  const base = cashRows.find((c) => c.currency === BASE_ROW) ?? cashRows.find((c) => c.currency === currency);
  const cash = num(base?.endingCash);

  const positions: SyncedPosition[] = flexElements(body, "OpenPosition")
    .filter((p) => p.assetCategory !== "CASH" && num(p.position) !== 0)
    .map((p) => {
      const fx = toAccount(p);
      return {
        ticker: p.symbol,
        shares: num(p.position),
        avgCost: num(p.costBasisPrice),
        currency: p.currency || "USD",
        currentPrice: num(p.markPrice) || null,
        marketValue: num(p.positionValue) * fx,
        unrealizedPnl: num(p.fifoPnlUnrealized) * fx,
      };
    });

  // Closing executions carry the realized FIFO result; convert to the account currency.
  const lots: SyncedLot[] = flexElements(body, "Trade")
    .filter(
      (t) =>
        t.levelOfDetail === "EXECUTION" &&
        t.assetCategory === "STK" &&
        (t.openCloseIndicator ?? "").includes("C") &&
        num(t.fifoPnlRealized) !== 0,
    )
    .map((t) => {
      const fx = toAccount(t);
      return {
        closeTradeId: `ibkr:${t.tradeID || t.transactionID}`,
        ticker: t.symbol,
        shares: Math.abs(num(t.quantity)),
        closeDate: flexDate(t.tradeDate || t.dateTime),
        closePrice: num(t.tradePrice),
        closeFees: Math.abs(num(t.ibCommission)) * fx,
        realizedGain: num(t.fifoPnlRealized) * fx,
      };
    });

  // Every stock/CFD execution → `trades` (the journal rebuilds round-trips from these).
  const trades: SyncedTrade[] = flexElements(body, "Trade")
    .filter(
      (t) =>
        t.levelOfDetail === "EXECUTION" &&
        (t.assetCategory === "STK" || t.assetCategory === "CFD") &&
        !!(t.tradeID || t.transactionID) &&
        num(t.quantity) !== 0 &&
        num(t.tradePrice) > 0,
    )
    .map((t) => {
      const qty = num(t.quantity);
      const side = (t.buySell ?? "").toUpperCase().startsWith("SELL") || qty < 0 ? "SELL" : "BUY";
      return {
        id: `ibkr:${t.tradeID || t.transactionID}`,
        ticker: t.symbol,
        side,
        shares: Math.abs(qty),
        price: num(t.tradePrice),
        fees: Math.abs(num(t.ibCommission)),
        currency: t.currency || "USD",
        executedAt: flexDateTime(t.dateTime || t.tradeDate),
      };
    });

  // Deposits/withdrawals (needs the Cash Transactions section in the Flex query;
  // absent → no rows). Converted to the account currency with the row's fxRateToBase.
  const flows: SyncedFlow[] = flexElements(body, "CashTransaction")
    .filter(
      (c) =>
        /deposit|withdraw/i.test(c.type ?? "") &&
        c.currency !== BASE_ROW &&
        (c.levelOfDetail ?? "DETAIL").toUpperCase() !== "SUMMARY" &&
        !!c.transactionID &&
        !!(c.dateTime || c.reportDate || c.settleDate) &&
        num(c.amount) !== 0,
    )
    .map((c) => ({
      externalId: `ibkr:${c.transactionID}`,
      date: flexDate(c.dateTime || c.reportDate || c.settleDate),
      amount: num(c.amount) * toAccount(c),
      note: c.description ? c.description.slice(0, 120) : null,
    }));

  const holdings = positions.reduce((s, p) => s + (p.marketValue ?? 0), 0);
  return {
    accountId: stmt.accountId ?? null,
    cash,
    accountValue: cash + holdings,
    currency,
    asOf: flexDate(stmt.toDate).toISOString(),
    positions,
    lots,
    trades,
    flows,
    ...(notes.length ? { notes } : {}),
  };
}

/** "yyyyMMdd;HHmmss" (or a bare date) → Date, read as UTC. */
export function flexDateTime(v: string): Date {
  const d = flexDate(v);
  const m = /;(\d{2})(\d{2})(\d{2})/.exec(v ?? "");
  if (m) d.setUTCHours(+m[1], +m[2], +m[3]);
  return d;
}

async function flexGet(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA },
    cache: "no-store",
    // Flex reports can take a while to generate server-side; 45 s is generous but bounded.
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`IBKR Flex HTTP ${res.status}`);
  return res.text();
}

export async function fetchIbkrFlex(
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((r) => setTimeout(r, ms)),
): Promise<BrokerSnapshot> {
  const token = process.env.IBKR_FLEX_TOKEN;
  const query = process.env.IBKR_FLEX_QUERY_ID;
  if (!token || !query) throw new Error("IBKR Flex token not configured.");

  const req = await flexGet(
    `${FLEX_BASE}/SendRequest?t=${encodeURIComponent(token)}&q=${encodeURIComponent(query)}&v=3`,
  );
  const ref = req.match(/<ReferenceCode>(\d+)<\/ReferenceCode>/)?.[1];
  if (!ref) {
    const msg = req.match(/<ErrorMessage>([^<]+)/)?.[1] ?? "no reference code";
    throw new Error(`IBKR Flex request failed: ${msg}`);
  }

  // Report generation is async on IBKR's side; poll until it is ready.
  for (let attempt = 0; attempt < 8; attempt++) {
    await sleep(attempt === 0 ? 3000 : 5000);
    const body = await flexGet(
      `${FLEX_BASE}/GetStatement?t=${encodeURIComponent(token)}&q=${ref}&v=3`,
    );
    if (body.includes("<FlexQueryResponse")) return parseFlexStatement(body);
    const code = body.match(/<ErrorCode>(\d+)/)?.[1];
    if (code !== "1019") {
      const msg = body.match(/<ErrorMessage>([^<]+)/)?.[1] ?? "unknown error";
      throw new Error(`IBKR Flex statement failed: ${msg}`);
    }
  }
  throw new Error("IBKR Flex report still generating — try again in a minute.");
}

// ─── Apply to the database ──────────────────────────────────────────────

export const T212_BOOK = "Trading212 Invest";
export const IBKR_BOOK = "Interactive Brokers";

/** Thrown in cron mode when the user has no book for a broker — cron never creates one. */
export class NoBookError extends Error {}

async function findOrCreateBook(
  userId: string,
  name: string,
  broker: string,
  accountId: string | null,
  currency: string,
  createBooks = true,
) {
  const existing = await prisma.portfolio.findFirst({ where: { userId, name } });
  if (existing) return existing;
  if (!createBooks) throw new NoBookError(`no "${name}" book for this user — cron sync never creates one`);
  return prisma.portfolio.create({
    data: {
      userId,
      name,
      broker,
      source: `${broker}-API`,
      sourceAccountId: accountId,
      baseCurrency: currency,
      accountCurrency: currency,
    },
  });
}

/**
 * Cash flows in the user's base currency, each from its own currency at today's rate. A flow without
 * a rate is left out and counted; the next sync adds it (flows are keyed by the broker's id).
 */
async function flowsInBase(
  flows: SyncedFlow[],
  accountCurrency: string,
  base: string,
): Promise<{ flows: SyncedFlow[]; skipped: string[] }> {
  const from = [...new Set(flows.map((f) => f.currency ?? accountCurrency))];
  const rates = new Map(await Promise.all(from.map(async (c) => [c, c === base ? 1 : await getRate(c, base)] as const)));
  const out: SyncedFlow[] = [];
  for (const f of flows) {
    const rate = rates.get(f.currency ?? accountCurrency) ?? null;
    if (rate !== null) out.push({ ...f, amount: f.amount * rate, currency: base });
  }
  return { flows: out, skipped: from.filter((c) => (rates.get(c) ?? null) === null) };
}

/**
 * Replace the book's positions with the broker's, set cash/value, add new
 * realized lots. Refuses to wipe a non-empty book with an empty broker
 * snapshot (IBKR Flex is end-of-day: same-day buys are not in it yet).
 */
export async function applySnapshot(
  userId: string,
  bookName: string,
  broker: "T212" | "IBKR",
  snap: BrokerSnapshot,
  createBooks = true,
): Promise<SyncResult> {
  const book = await findOrCreateBook(userId, bookName, broker, snap.accountId, snap.currency, createBooks);
  const current = await prisma.position.count({ where: { portfolioId: book.id } });

  // Executions + cash flows are history, not state: written on every pull, keyed
  // by the broker's id, so a re-sync is a no-op. Only ever into THIS book — the
  // hand-typed trades of other books are never touched.
  const base = await getBaseCurrency(userId);
  const { flows, skipped } = await flowsInBase(snap.flows ?? [], snap.currency, base);
  const { tradesWritten, flowsAdded, dividendsWritten } = await writeHistory(book.id, { ...snap, flows });
  const extra = [
    tradesWritten ? `${tradesWritten} executions` : "",
    dividendsWritten ? `${dividendsWritten} dividends` : "",
    flowsAdded ? `${flowsAdded} new cash flows` : "",
    skipped.length ? `cash flows skipped: no ${skipped.join(", ")} to ${base} rate right now` : "",
    ...(snap.notes ?? []),
  ].filter(Boolean);

  if (snap.positions.length === 0 && current > 0) {
    return {
      broker,
      ok: true,
      asOf: snap.asOf,
      tradesWritten,
      flowsAdded,
      dividendsWritten,
      message: `${broker} report (as of ${snap.asOf.slice(0, 10)}) has no positions yet — kept the current ${current}.${extra.length ? ` ${extra.join(" · ")}` : ""}`,
    };
  }

  let lotsAdded = 0;
  await prisma.$transaction(async (tx) => {
    await tx.position.deleteMany({ where: { portfolioId: book.id } });
    if (snap.positions.length) {
      await tx.position.createMany({
        data: snap.positions.map((p) => ({ ...p, valueCurrency: snap.currency, portfolioId: book.id })),
      });
    }
    await tx.portfolio.update({
      where: { id: book.id },
      data: { cash: snap.cash, accountValue: snap.accountValue, accountCurrency: snap.currency },
    });

    for (const lot of snap.lots) {
      const seen = await tx.lot.findFirst({
        where: { portfolioId: book.id, closeTradeId: lot.closeTradeId },
      });
      if (seen) continue;
      // A lot typed in by hand before the sync existed — adopt it, don't duplicate.
      const manual = await tx.lot.findFirst({
        where: {
          portfolioId: book.id,
          ticker: lot.ticker,
          closeDate: lot.closeDate,
          tradeId: null,
          closeTradeId: null,
        },
      });
      if (manual) {
        await tx.lot.update({
          where: { id: manual.id },
          data: { closeTradeId: lot.closeTradeId, realizedGain: lot.realizedGain, currency: snap.currency },
        });
        continue;
      }
      await tx.lot.create({
        data: {
          portfolioId: book.id,
          ticker: lot.ticker,
          openDate: lot.closeDate,
          shares: lot.shares,
          costBasis: lot.closePrice,
          closeDate: lot.closeDate,
          closePrice: lot.closePrice,
          closeFees: lot.closeFees,
          realizedGain: lot.realizedGain,
          status: "CLOSED",
          currency: snap.currency,
          closeTradeId: lot.closeTradeId,
        },
      });
      lotsAdded++;
    }
  });

  return {
    broker,
    ok: true,
    asOf: snap.asOf,
    positions: snap.positions.length,
    lotsAdded,
    tradesWritten,
    flowsAdded,
    dividendsWritten,
    accountValue: snap.accountValue,
    message: `${broker}: ${snap.positions.length} positions, ${formatCurrency(snap.accountValue, snap.currency)}${lotsAdded ? `, ${lotsAdded} new closed lots` : ""}.${extra.length ? ` ${extra.join(" · ")}` : ""}`,
  };
}

/** Upsert executions + dividends (id = broker id) and insert unseen cash flows (already in the base currency). Idempotent. */
export async function writeHistory(
  portfolioId: string,
  snap: Pick<BrokerSnapshot, "trades" | "flows" | "dividends">,
): Promise<{ tradesWritten: number; flowsAdded: number; dividendsWritten: number }> {
  const trades = snap.trades ?? [];
  const flows = snap.flows ?? [];
  const dividends = snap.dividends ?? [];
  if (dividends.length) {
    await prisma.$transaction(
      dividends.map(({ id, ...d }) =>
        prisma.dividend.upsert({
          where: { id },
          create: { id, ...d, portfolioId },
          // Same broker reference = same payment: refresh the numbers, never move it to another book.
          update: d,
        }),
      ),
    );
  }
  if (trades.length) {
    await prisma.$transaction(
      trades.map((t) =>
        prisma.trade.upsert({
          where: { id: t.id },
          create: { ...t, portfolioId },
          // Same broker id = same execution: refresh the numbers, never move it to another book.
          update: {
            ticker: t.ticker,
            side: t.side,
            shares: t.shares,
            price: t.price,
            fees: t.fees,
            currency: t.currency,
            executedAt: t.executedAt,
          },
        }),
      ),
    );
  }
  let flowsAdded = 0;
  if (flows.length) {
    const r = await prisma.cashFlow.createMany({
      data: flows.map((f) => ({
        portfolioId,
        date: f.date,
        amount: f.amount,
        source: f.externalId.split(":")[0],
        externalId: f.externalId,
        note: f.note,
      })),
      skipDuplicates: true,
    });
    flowsAdded = r.count;
  }
  return { tradesWritten: trades.length, flowsAdded, dividendsWritten: dividends.length };
}

/**
 * The users who own a synced book today — a portfolio named like a broker book AND created by
 * the sync (`source` "<broker>-API"; a manual book with the same free-text name never counts) —
 * the only accounts the unattended cron sync runs for. `BROKER_SYNC_OWNER_ID` set → that user
 * only (the cron path must not copy broker data into any account that merely holds a book
 * with the right name).
 */
export async function brokerBookOwners(): Promise<string[]> {
  const owner = process.env.BROKER_SYNC_OWNER_ID?.trim();
  const rows = await prisma.portfolio.findMany({
    where: {
      name: { in: [T212_BOOK, IBKR_BOOK] },
      source: { in: ["T212-API", "IBKR-API"] },
      ...(owner ? { userId: owner } : {}),
    },
    select: { userId: true },
    distinct: ["userId"],
  });
  return rows.map((r) => r.userId);
}

export const SYNC_OWNER_ONLY =
  "Broker sync is limited to the administrator account — the Trading 212 / IBKR credentials belong to this installation, so other accounts cannot pull them.";

/**
 * The broker credentials are app-wide (environment variables), so only one account may run a
 * session sync — anyone else pressing Sync would copy the real broker data into their own new
 * books. That account is `BROKER_SYNC_OWNER_ID` (a user id) when set, otherwise any
 * administrator (the login created on the first start is one; the demo user is not).
 */
export async function isBrokerSyncOwner(userId: string): Promise<boolean> {
  const owner = process.env.BROKER_SYNC_OWNER_ID?.trim();
  if (owner) return userId === owner;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role === "ADMIN";
}

/**
 * Pull every broker into the user's books. `createBooks: false` (cron mode) syncs
 * only books the user already has and fetches nothing for a missing one.
 */
export async function syncBrokers(
  userId: string,
  { createBooks = true }: { createBooks?: boolean } = {},
): Promise<SyncResult[]> {
  const jobs: Array<[
    "T212" | "IBKR",
    string,
    () => Promise<BrokerSnapshot>,
  ]> = [
    ["T212", T212_BOOK, fetchT212],
    ["IBKR", IBKR_BOOK, () => fetchIbkrFlex()],
  ];
  return Promise.all(
    jobs.map(async ([broker, book, fetcher]) => {
      try {
        if (!createBooks && !(await prisma.portfolio.findFirst({ where: { userId, name: book }, select: { id: true } }))) {
          return { broker, ok: false, message: `skipped: no "${book}" book for this user (cron never creates one)` };
        }
        return await applySnapshot(userId, book, broker, await fetcher(), createBooks);
      } catch (e) {
        return {
          broker,
          ok: false,
          message: e instanceof Error ? e.message : String(e),
        };
      }
    }),
  );
}

// ─── Status (the /ibkr "Broker Sync" page) ──────────────────────────────

export interface BrokerStatus {
  broker: "T212" | "IBKR";
  book: string;
  /** Credentials present in the env (environment variables, see .env.example). */
  configured: boolean;
  /** The synced book exists in the DB (created on the first successful pull). */
  bookExists: boolean;
  /**
   * Last write to the book row. A sync updates cash/value on every successful pull,
   * so this is the last sync time — no dedicated column exists. A manual edit of the
   * book also bumps it, and a pull that keeps the positions (empty end-of-day report)
   * does not.
   */
  lastSyncedAt: string | null;
  positions: number;
  accountValue: number | null;
  cash: number | null;
  currency: string | null;
}

/** Read-only view of what the last syncs left in the DB, per broker book. */
export async function brokerSyncStatus(userId: string): Promise<BrokerStatus[]> {
  const books: Array<["T212" | "IBKR", string, boolean]> = [
    [
      "T212",
      T212_BOOK,
      !!(process.env.TRADING212_API_KEY && process.env.TRADING212_API_SECRET),
    ],
    [
      "IBKR",
      IBKR_BOOK,
      !!(process.env.IBKR_FLEX_TOKEN && process.env.IBKR_FLEX_QUERY_ID),
    ],
  ];
  return Promise.all(
    books.map(async ([broker, book, configured]) => {
      const row = await prisma.portfolio.findFirst({
        where: { userId, name: book },
        select: {
          updatedAt: true,
          accountValue: true,
          cash: true,
          accountCurrency: true,
          baseCurrency: true,
          _count: { select: { positions: true } },
        },
      });
      return {
        broker,
        book,
        configured,
        bookExists: !!row,
        lastSyncedAt: row ? row.updatedAt.toISOString() : null,
        positions: row?._count.positions ?? 0,
        accountValue: row?.accountValue ?? null,
        cash: row?.cash ?? null,
        currency: row ? (row.accountCurrency ?? row.baseCurrency) : null,
      };
    }),
  );
}
