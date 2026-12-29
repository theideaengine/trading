export interface ParsedPosition {
  ticker: string;
  shares: number;
  avgCost: number;
  currency: string;
}

export interface ParsedTrade {
  ticker: string;
  side: "buy" | "sell";
  shares: number;
  price: number;
  fees: number;
  currency: string;
  executedAt: Date;
}

/** A CLOSED lot carrying the broker's own realized result for one sell. */
export interface ParsedClosedLot {
  ticker: string;
  shares: number;
  /** Average cost per share before the sale, account currency. */
  costBasis: number;
  /** Net proceeds per share (Total / shares), account currency. */
  closePrice: number;
  closeFees: number;
  openDate: Date;
  closeDate: Date;
  /** The broker's Result for the sale — used as-is, never recomputed. */
  realizedGain: number;
  currency: string;
}

export interface ParsedImport {
  positions: ParsedPosition[];
  trades: ParsedTrade[];
  closedLots?: ParsedClosedLot[];
  /** Account currency detected from the export (Trading212 only). */
  accountCurrency?: string;
  warnings?: string[];
  /** ticker → ISIN, where the file names it (Trading212). */
  isins?: Record<string, string>;
}

/** Order executions only. Dividends, interest, deposits, withdrawals, card
 * spending and currency conversions never change a share count. */
const T212_TRADE_ACTION = /^(market|limit|stop|stop limit) (buy|sell)$/i;

const round2 = (n: number) => Math.round(n * 100) / 100;

function num(v: string | undefined): number | null {
  if (v === undefined) return null;
  const n = parseFloat(v.replace(/"/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

/** "Result (EUR)" → "EUR"; "Result" → null. */
function headerCurrency(h: string): string | null {
  const m = /\(([A-Za-z]{3})\)\s*$/.exec(h);
  return m ? m[1] : null;
}

/**
 * Parse a Trading212 CSV export (Invest/ISA — real shares).
 *
 * Money is taken in the ACCOUNT currency, the way T212 reports it:
 *  - `Exchange rate` = instrument-currency units per 1 account-currency unit,
 *    so the gross in account currency is shares × price ÷ rate;
 *  - `Total` is the account-currency amount actually paid (buy) or received
 *    (sell); the fee is the gap between the two, never USD price × shares
 *    set against a EUR total;
 *  - `Result` on a sell is the broker's realized gain → a CLOSED lot.
 * Both the current layout ("Result" + "Currency (Result)") and the older one
 * ("Result (EUR)", "Total (EUR)") are read.
 *
 * Trades keep the executed price in the instrument currency; their fee is
 * converted into that currency so a trade row stays in one currency.
 * Positions carry their cost in the account currency (from `Total`); a sell
 * reduces the cost proportionally (average cost).
 */
export function parseTrading212CSV(csv: string): ParsedImport {
  const lines = csv.replace(/^﻿/, "").trim().split(/\r?\n/);
  if (lines.length < 2) return { positions: [], trades: [] };

  const header = parseCSVLine(lines[0]).map((h) => h.replace(/"/g, "").trim());
  const find = (pred: (h: string) => boolean) => header.findIndex(pred);
  const tickerIdx = find((h) => h === "Ticker");
  const isinIdx = find((h) => h === "ISIN");
  const isins: Record<string, string> = {};
  const actionIdx = find((h) => h === "Action");
  const sharesIdx = find((h) => h.startsWith("No. of shares"));
  const priceIdx = find((h) => h.startsWith("Price / share"));
  const priceCcyIdx = find((h) => h === "Currency (Price / share)");
  const rateIdx = find((h) => h === "Exchange rate");
  const timeIdx = find((h) => h === "Time");
  const totalIdx = find((h) => h === "Total" || /^Total \([A-Za-z]{3}\)$/.test(h));
  const totalCcyIdx = find((h) => h === "Currency (Total)");
  const resultIdx = find((h) => h === "Result" || /^Result \([A-Za-z]{3}\)$/.test(h));
  const resultCcyIdx = find((h) => h === "Currency (Result)");
  const totalHeaderCcy = totalIdx >= 0 ? headerCurrency(header[totalIdx]) : null;
  const resultHeaderCcy = resultIdx >= 0 ? headerCurrency(header[resultIdx]) : null;

  if (tickerIdx === -1 || sharesIdx === -1 || actionIdx === -1) {
    return { positions: [], trades: [] };
  }

  const trades: ParsedTrade[] = [];
  const closedLots: ParsedClosedLot[] = [];
  const warnings: string[] = [];
  let accountCurrency: string | undefined;
  let sellsWithoutResult = 0;
  let rowsWithoutRate = 0;
  let splitRows = 0;

  const positionMap = new Map<
    string,
    { shares: number; cost: number; currency: string; openedAt: Date | null }
  >();

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCSVLine(lines[i]);
    const action = (cols[actionIdx] ?? "").trim();
    const m = T212_TRADE_ACTION.exec(action);
    if (!m) {
      // dividend / interest / deposit / withdrawal / conversion: no shares.
      if (/^stock split/i.test(action)) splitRows++;
      continue;
    }

    const ticker = cols[tickerIdx]?.trim();
    if (!ticker) continue;
    const shares = num(cols[sharesIdx]) ?? 0;
    if (!(shares > 0)) continue;
    const isin = cols[isinIdx]?.trim();
    if (isin) isins[ticker] = isin;

    const side: "buy" | "sell" = m[2].toLowerCase() === "sell" ? "sell" : "buy";
    const price = num(cols[priceIdx]) ?? 0;
    const priceCcy = cols[priceCcyIdx]?.trim() || "USD";
    const rowAcctCcy =
      cols[totalCcyIdx]?.trim() ||
      totalHeaderCcy ||
      cols[resultCcyIdx]?.trim() ||
      resultHeaderCcy ||
      priceCcy;
    accountCurrency ??= rowAcctCcy;
    const executedAt = parseDate(cols[timeIdx]?.trim());

    // Instrument-ccy units per account-ccy unit. Same currency → 1.
    let fx = num(cols[rateIdx]);
    if (priceCcy === rowAcctCcy) fx = 1;
    const total = num(cols[totalIdx]);

    let grossAcct: number;
    let feeAcct = 0;
    if (fx !== null && fx > 0) {
      grossAcct = (shares * price) / fx;
      if (total !== null) {
        feeAcct = Math.max(
          0,
          round2(side === "buy" ? total - grossAcct : grossAcct - total),
        );
      }
    } else {
      // No usable rate: the Total is still the account-currency truth.
      rowsWithoutRate++;
      grossAcct = total ?? 0;
    }
    const paidOrReceived = total ?? (side === "buy" ? grossAcct + feeAcct : grossAcct - feeAcct);
    const feeInstrument = fx !== null && fx > 0 ? round2(feeAcct * fx) : 0;

    trades.push({
      ticker,
      side,
      shares,
      price,
      fees: feeInstrument,
      currency: priceCcy,
      executedAt,
    });

    const pos = positionMap.get(ticker) ?? {
      shares: 0,
      cost: 0,
      currency: rowAcctCcy,
      openedAt: null,
    };

    if (side === "buy") {
      if (pos.shares <= 1e-9) pos.openedAt = executedAt;
      pos.shares += shares;
      pos.cost += paidOrReceived; // fee-inclusive EUR (account-ccy) cost
    } else {
      const held = pos.shares;
      const sold = Math.min(shares, held);
      const avg = held > 1e-9 ? pos.cost / held : 0;
      const result = num(cols[resultIdx]);
      const resultCcy =
        cols[resultCcyIdx]?.trim() || resultHeaderCcy || rowAcctCcy;

      if (result !== null) {
        closedLots.push({
          ticker,
          shares,
          costBasis: avg,
          closePrice: shares > 0 ? paidOrReceived / shares : 0,
          closeFees: feeAcct,
          openDate: pos.openedAt ?? executedAt,
          closeDate: executedAt,
          realizedGain: result,
          currency: resultCcy,
        });
      } else {
        sellsWithoutResult++;
      }

      // Average cost: a sale removes its proportional share of the cost.
      pos.cost -= avg * sold;
      pos.shares = held - sold;
      if (pos.shares <= 1e-9) {
        pos.shares = 0;
        pos.cost = 0;
        pos.openedAt = null;
      }
    }
    positionMap.set(ticker, pos);
  }

  if (sellsWithoutResult > 0)
    warnings.push(
      `${sellsWithoutResult} sell(s) had no Result value — no closed lot was recorded for them.`,
    );
  if (splitRows > 0)
    warnings.push(
      `${splitRows} stock-split row(s) were not applied — check the share counts of split tickers against the broker.`,
    );
  if (rowsWithoutRate > 0)
    warnings.push(
      `${rowsWithoutRate} trade(s) had no exchange rate — their fee could not be derived and was set to 0.`,
    );

  const positions: ParsedPosition[] = [];
  for (const [ticker, data] of positionMap) {
    if (data.shares > 0.001) {
      positions.push({
        ticker,
        shares: data.shares,
        avgCost: data.cost / data.shares,
        currency: data.currency,
      });
    }
  }

  return { positions, trades, closedLots, accountCurrency, warnings, isins };
}

/**
 * Parse IBKR Activity Statement CSV export
 * Extracts Open Positions and Trades sections
 */
export function parseIBKRCSV(csv: string): ParsedImport {
  const lines = csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split("\n");
  const positions: ParsedPosition[] = [];
  const trades: ParsedTrade[] = [];

  for (const line of lines) {
    const cols = parseCSVLine(line);

    // Open Positions — Summary rows
    if (
      cols[0] === "Open Positions" &&
      cols[1] === "Data" &&
      cols[2] === "Summary" &&
      cols[3] === "Stocks"
    ) {
      const currency = cols[4] || "USD";
      const ticker = cols[5];
      const shares = num(cols[6]?.replace(/,/g, "")) ?? 0;
      const costPrice = num(cols[8]?.replace(/,/g, "")) ?? 0;
      if (ticker && shares > 0) {
        positions.push({ ticker, shares, avgCost: costPrice, currency });
      }
    }

    // Trades — Order rows for Stocks only
    if (
      cols[0] === "Trades" &&
      cols[1] === "Data" &&
      cols[2] === "Order" &&
      cols[3] === "Stocks"
    ) {
      const currency = cols[4] || "USD";
      const ticker = cols[5];
      const dateStr = cols[6];
      const quantity = num(cols[7]?.replace(/,/g, "")) ?? 0;
      const price = num(cols[8]?.replace(/,/g, "")) ?? 0;
      const fees = Math.abs(num(cols[11]?.replace(/,/g, "")) ?? 0);

      if (ticker && quantity !== 0) {
        trades.push({
          ticker,
          side: quantity > 0 ? "buy" : "sell",
          shares: Math.abs(quantity),
          price,
          fees,
          currency,
          executedAt: parseDate(dateStr?.replace(",", "")),
        });
      }
    }
  }

  return { positions, trades };
}

function parseDate(dateStr: string | undefined): Date {
  if (!dateStr) return new Date();
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return new Date();
  return parsed;
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}
