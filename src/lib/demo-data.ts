/**
 * Demo data: one invented brokerage account. Every quantity, price, date and amount is made up;
 * the tickers are real, well-known symbols only so that live quotes and charts work.
 * Pure and repeatable (own random numbers with a fixed seed), dates are relative to "today".
 */

export interface DemoPosition {
  ticker: string;
  shares: number;
  avgCost: number;
  sector: string;
}

export interface DemoTrade {
  ticker: string;
  side: "BUY" | "SELL";
  shares: number;
  price: number;
  fees: number;
  daysAgo: number;
}

export interface DemoLot {
  ticker: string;
  shares: number;
  costBasis: number;
  /** This lot's share of the buy fee: a buy that was partly sold is split over both lots. */
  fees: number;
  openDaysAgo: number;
  /** Closed lots only. */
  closeDaysAgo?: number;
  closePrice?: number;
}

export interface DemoDividend {
  ticker: string;
  shares: number;
  grossRate: number;
  exDaysAgo: number;
}

export const DEMO_CURRENCY = "USD";
export const DEMO_BASE_CURRENCY = "EUR";

export const DEMO_POSITIONS: DemoPosition[] = [
  { ticker: "AAPL", shares: 20, avgCost: 150, sector: "Technology" },
  { ticker: "MSFT", shares: 10, avgCost: 300, sector: "Technology" },
  { ticker: "KO", shares: 40, avgCost: 58, sector: "Consumer Defensive" },
  { ticker: "JNJ", shares: 15, avgCost: 155, sector: "Healthcare" },
  { ticker: "PG", shares: 12, avgCost: 145, sector: "Consumer Defensive" },
  { ticker: "V", shares: 8, avgCost: 240, sector: "Financial Services" },
  { ticker: "SPY", shares: 6, avgCost: 480, sector: "Index fund" },
  { ticker: "GLD", shares: 10, avgCost: 190, sector: "Gold" },
];

/** Buys that build the positions above, plus three sales (one of them in an earlier calendar year). */
export const DEMO_TRADES: DemoTrade[] = [
  { ticker: "AAPL", side: "BUY", shares: 30, price: 150, fees: 1, daysAgo: 400 },
  { ticker: "AAPL", side: "SELL", shares: 10, price: 185, fees: 1, daysAgo: 120 },
  { ticker: "MSFT", side: "BUY", shares: 10, price: 300, fees: 1, daysAgo: 380 },
  { ticker: "KO", side: "BUY", shares: 60, price: 58, fees: 1, daysAgo: 370 },
  { ticker: "KO", side: "SELL", shares: 20, price: 62, fees: 1, daysAgo: 90 },
  { ticker: "JNJ", side: "BUY", shares: 10, price: 140, fees: 1, daysAgo: 560 },
  { ticker: "JNJ", side: "SELL", shares: 10, price: 156, fees: 1, daysAgo: 430 },
  { ticker: "JNJ", side: "BUY", shares: 15, price: 155, fees: 1, daysAgo: 300 },
  { ticker: "PG", side: "BUY", shares: 12, price: 145, fees: 1, daysAgo: 260 },
  { ticker: "V", side: "BUY", shares: 8, price: 240, fees: 1, daysAgo: 220 },
  { ticker: "SPY", side: "BUY", shares: 6, price: 480, fees: 1, daysAgo: 200 },
  { ticker: "GLD", side: "BUY", shares: 10, price: 190, fees: 1, daysAgo: 180 },
];

/** Lots that match DEMO_TRADES: the open remainder per ticker and the three closed sales. */
export const DEMO_LOTS: DemoLot[] = [
  { ticker: "AAPL", shares: 20, costBasis: 150, fees: 0.6667, openDaysAgo: 400 },
  { ticker: "AAPL", shares: 10, costBasis: 150, fees: 0.3333, openDaysAgo: 400, closeDaysAgo: 120, closePrice: 185 },
  { ticker: "MSFT", shares: 10, costBasis: 300, fees: 1, openDaysAgo: 380 },
  { ticker: "KO", shares: 40, costBasis: 58, fees: 0.6667, openDaysAgo: 370 },
  { ticker: "KO", shares: 20, costBasis: 58, fees: 0.3333, openDaysAgo: 370, closeDaysAgo: 90, closePrice: 62 },
  { ticker: "JNJ", shares: 15, costBasis: 155, fees: 1, openDaysAgo: 300 },
  { ticker: "JNJ", shares: 10, costBasis: 140, fees: 1, openDaysAgo: 560, closeDaysAgo: 430, closePrice: 156 },
  { ticker: "PG", shares: 12, costBasis: 145, fees: 1, openDaysAgo: 260 },
  { ticker: "V", shares: 8, costBasis: 240, fees: 1, openDaysAgo: 220 },
  { ticker: "SPY", shares: 6, costBasis: 480, fees: 1, openDaysAgo: 200 },
  { ticker: "GLD", shares: 10, costBasis: 190, fees: 1, openDaysAgo: 180 },
];

export const DEMO_DIVIDENDS: DemoDividend[] = [
  { ticker: "KO", shares: 40, grossRate: 0.5, exDaysAgo: 75 },
  { ticker: "JNJ", shares: 15, grossRate: 1.2, exDaysAgo: 60 },
  { ticker: "PG", shares: 12, grossRate: 1.0, exDaysAgo: 50 },
  { ticker: "AAPL", shares: 20, grossRate: 0.25, exDaysAgo: 40 },
  { ticker: "MSFT", shares: 10, grossRate: 0.75, exDaysAgo: 30 },
  { ticker: "KO", shares: 60, grossRate: 0.5, exDaysAgo: 165 },
  { ticker: "SPY", shares: 6, grossRate: 1.8, exDaysAgo: 45 },
];

/**
 * Money in (+) and out (−) of the account, in EUR (day offsets are before today). The deposits cover every purchase on
 * its day, and the withdrawal takes out what the sales brought back, so little cash is left beside the positions.
 */
export const DEMO_CASH_FLOWS: { daysAgo: number; amount: number; note: string }[] = [
  { daysAgo: 565, amount: 4000, note: "Demo deposit" },
  { daysAgo: 405, amount: 8000, note: "Demo deposit" },
  { daysAgo: 275, amount: 7000, note: "Demo deposit" },
  { daysAgo: 90, amount: -3100, note: "Demo withdrawal" },
];

export const DEMO_WATCHLIST = { name: "Demo watchlist", items: [
  { ticker: "GOOGL", notes: "Example note", targetPrice: 200 },
  { ticker: "AMZN", notes: "Example note", targetPrice: 220 },
  { ticker: "COST", notes: "Example note", targetPrice: 900 },
  { ticker: "SPY", notes: "Market index fund", targetPrice: 600 },
] };

export const DEMO_ALERTS = [
  { ticker: "AAPL", condition: "PRICE_ABOVE", threshold: 500, notes: "Example alert (never triggers)" },
  { ticker: "KO", condition: "PRICE_BELOW", threshold: 20, notes: "Example alert (never triggers)" },
];

/** How far back the demo's daily history goes. The holdings do not change inside this window. */
export const DEMO_HISTORY_DAYS = 89;

/**
 * The demo's daily account values: the demo positions at each day's real closing price, so the history agrees with what
 * the positions are worth today. `prices` and `costRate` are in the demo's base currency. Today is left out (the app
 * takes its own snapshot), and so is any day without a price for every position.
 */
export function demoSnapshots(
  days: string[],
  prices: Map<string, Map<string, number>>,
  costRate: (day: string) => number,
): { date: string; totalValue: number; totalCost: number }[] {
  const out: { date: string; totalValue: number; totalCost: number }[] = [];
  for (const date of days) {
    let value = 0;
    let cost = 0;
    let complete = true;
    for (const p of DEMO_POSITIONS) {
      const close = prices.get(p.ticker)?.get(date);
      if (close === undefined) {
        complete = false;
        break;
      }
      value += p.shares * close;
      cost += p.shares * p.avgCost * costRate(date);
    }
    if (complete) out.push({ date, totalValue: Math.round(value * 100) / 100, totalCost: Math.round(cost * 100) / 100 });
  }
  return out;
}
