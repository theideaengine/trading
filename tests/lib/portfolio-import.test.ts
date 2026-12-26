import { describe, it, expect } from "vitest";
import {
  parseTrading212CSV,
  parseIBKRCSV,
} from "@/lib/services/portfolioImport";

describe("parseTrading212CSV", () => {
  const T212_HEADER =
    "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Result,Currency (Result),Total,Currency (Total),Notes";

  it("parses a single buy trade", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:30:00,US0378331005,AAPL,Apple Inc,10,185.50,USD,1.0,,USD,1855.00,USD,`;

    const { positions, trades } = parseTrading212CSV(csv);

    expect(trades).toHaveLength(1);
    expect(trades[0].ticker).toBe("AAPL");
    expect(trades[0].side).toBe("buy");
    expect(trades[0].shares).toBe(10);
    expect(trades[0].price).toBe(185.5);
    expect(trades[0].currency).toBe("USD");

    expect(positions).toHaveLength(1);
    expect(positions[0].ticker).toBe("AAPL");
    expect(positions[0].shares).toBe(10);
    expect(positions[0].avgCost).toBeCloseTo(185.5);
  });

  it("parses multiple buys and aggregates position", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:00:00,US0378331005,AAPL,Apple Inc,10,180.00,USD,1.0,,USD,1800.00,USD,
Market buy,2029-01-20 14:00:00,US0378331005,AAPL,Apple Inc,5,190.00,USD,1.0,,USD,950.00,USD,`;

    const { positions, trades } = parseTrading212CSV(csv);

    expect(trades).toHaveLength(2);
    expect(positions).toHaveLength(1);
    expect(positions[0].shares).toBe(15);
    // avgCost = (10*180 + 5*190) / 15 = 2750/15 = 183.33
    expect(positions[0].avgCost).toBeCloseTo(183.33, 1);
  });

  it("handles buy then sell (position reduced)", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:00:00,US0378331005,AAPL,Apple Inc,10,180.00,USD,1.0,,USD,1800.00,USD,
Market sell,2029-02-01 11:00:00,US0378331005,AAPL,Apple Inc,4,200.00,USD,1.0,,USD,800.00,USD,`;

    const { positions, trades } = parseTrading212CSV(csv);

    expect(trades).toHaveLength(2);
    expect(trades[0].side).toBe("buy");
    expect(trades[1].side).toBe("sell");

    expect(positions).toHaveLength(1);
    expect(positions[0].shares).toBe(6);
  });

  it("removes positions with shares <= 0.001 (fully sold)", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:00:00,US0378331005,AAPL,Apple Inc,10,180.00,USD,1.0,,USD,1800.00,USD,
Market sell,2029-02-01 11:00:00,US0378331005,AAPL,Apple Inc,10,200.00,USD,1.0,,USD,2000.00,USD,`;

    const { positions, trades } = parseTrading212CSV(csv);

    expect(trades).toHaveLength(2);
    expect(positions).toHaveLength(0);
  });

  it("handles multiple tickers", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:00:00,US0378331005,AAPL,Apple Inc,10,180.00,USD,1.0,,USD,1800.00,USD,
Market buy,2029-01-15 10:05:00,US5949181045,MSFT,Microsoft,5,400.00,USD,1.0,,USD,2000.00,USD,
Market buy,2029-01-15 10:10:00,US88160R1014,TSLA,Tesla Inc,3,250.00,USD,1.0,,USD,750.00,USD,`;

    const { positions, trades } = parseTrading212CSV(csv);

    expect(trades).toHaveLength(3);
    expect(positions).toHaveLength(3);

    const tickers = positions.map((p) => p.ticker).sort();
    expect(tickers).toEqual(["AAPL", "MSFT", "TSLA"]);
  });

  it("calculates fees from total difference", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:00:00,US0378331005,AAPL,Apple Inc,10,185.50,USD,1.0,,USD,1856.50,USD,`;

    const { trades } = parseTrading212CSV(csv);

    // fees = |1856.50 - 10 * 185.50| = |1856.50 - 1855.00| = 1.50
    expect(trades[0].fees).toBeCloseTo(1.5);
  });

  it("returns empty for header-only CSV", () => {
    const { positions, trades } = parseTrading212CSV(T212_HEADER);
    expect(positions).toHaveLength(0);
    expect(trades).toHaveLength(0);
  });

  it("returns empty for empty string", () => {
    const { positions, trades } = parseTrading212CSV("");
    expect(positions).toHaveLength(0);
    expect(trades).toHaveLength(0);
  });

  it("returns empty for CSV with missing required columns", () => {
    const csv = "Action,Time,ISIN\nBuy,2029-01-01,US123";
    const { positions, trades } = parseTrading212CSV(csv);
    expect(positions).toHaveLength(0);
    expect(trades).toHaveLength(0);
  });

  it("handles quoted fields with commas", () => {
    const csv = `${T212_HEADER}
Market buy,2029-01-15 10:00:00,US0378331005,AAPL,"Apple, Inc.",10,185.50,USD,1.0,,USD,1855.00,USD,"Some, note"`;

    const { trades } = parseTrading212CSV(csv);
    expect(trades).toHaveLength(1);
    expect(trades[0].ticker).toBe("AAPL");
  });

  it("parses executedAt date correctly", () => {
    const csv = `${T212_HEADER}
Market buy,2029-06-15 14:30:00,US0378331005,AAPL,Apple Inc,10,185.50,USD,1.0,,USD,1855.00,USD,`;

    const { trades } = parseTrading212CSV(csv);
    const date = trades[0].executedAt;
    expect(date.getFullYear()).toBe(2029);
    expect(date.getMonth()).toBe(5); // June = 5
    expect(date.getDate()).toBe(15);
  });
});

describe("parseTrading212CSV — EUR account, non-1.0 exchange rate", () => {
  // Current T212 layout. Exchange rate = USD per 1 EUR (1.0850).
  const HEADER =
    "Action,Time,ISIN,Ticker,Name,Notes,ID,No. of shares,Price / share,Currency (Price / share),Exchange rate,Result,Currency (Result),Total,Currency (Total)";

  it("takes the EUR cost from Total and derives the real fee", () => {
    // 10 × $108.50 = $1,085.00 ÷ 1.085 = €1,000.00 gross; paid €1,001.50.
    const csv = `${HEADER}
Market buy,2031-07-10 15:30:00,US0079031078,AMD,Advanced Micro Devices,,EOF1,10,108.50,USD,1.0850,,,1001.50,EUR`;
    const { trades, positions, accountCurrency } = parseTrading212CSV(csv);

    expect(accountCurrency).toBe("EUR");
    // Fee is €1.50 (not the fake |€1,001.50 − $1,085| = 83.50).
    expect(trades[0].fees).toBeCloseTo(1.5 * 1.085, 2); // stored in trade currency (USD)
    expect(trades[0].currency).toBe("USD");
    expect(trades[0].price).toBe(108.5);

    expect(positions).toHaveLength(1);
    expect(positions[0].currency).toBe("EUR");
    expect(positions[0].avgCost).toBeCloseTo(100.15, 6); // €1,001.50 / 10
  });

  it("a sell reduces the cost proportionally and records the broker Result", () => {
    const csv = `${HEADER}
Market buy,2031-07-10 15:30:00,US0079031078,AMD,AMD,,A1,10,108.50,USD,1.0850,,,1000.00,EUR
Limit buy,2031-07-11 15:30:00,US0079031078,AMD,AMD,,A2,10,130.20,USD,1.0850,,,1200.00,EUR
Market sell,2031-08-06 16:00:00,US0079031078,AMD,AMD,,A3,5,151.90,USD,1.0850,149.50,EUR,699.50,EUR`;
    const { positions, closedLots } = parseTrading212CSV(csv);

    // avg €110.00 before the sale; 5 sold → cost €2,200 − €550 = €1,650 for 15.
    expect(positions[0].shares).toBe(15);
    expect(positions[0].avgCost).toBeCloseTo(110, 6);

    expect(closedLots).toHaveLength(1);
    const l = closedLots![0];
    expect(l.realizedGain).toBe(149.5); // the broker's Result, as-is
    expect(l.currency).toBe("EUR");
    expect(l.shares).toBe(5);
    expect(l.costBasis).toBeCloseTo(110, 6);
    expect(l.closePrice).toBeCloseTo(139.9, 6); // €699.50 / 5
    expect(l.closeFees).toBeCloseTo(0.5, 2); // 5 × 151.90 ÷ 1.085 = €700.00 − €699.50
    expect(l.openDate.getDate()).toBe(10);
    expect(l.closeDate.getMonth()).toBe(7); // August
  });

  it("dividends, interest, deposits and conversions never change shares", () => {
    const csv = `${HEADER}
Deposit,2031-07-01 09:00:00,,,,,D1,,,,,,,5000.00,EUR
Market buy,2031-07-10 15:30:00,US0079031078,AMD,AMD,,A1,10,108.50,USD,1.0850,,,1000.00,EUR
Dividend (Dividend),2031-07-20 09:00:00,US0079031078,AMD,AMD,,V1,10,0.50,USD,1.0850,,,4.60,EUR
Interest on cash,2031-07-31 09:00:00,,,,,I1,,,,,,,1.23,EUR
Currency conversion,2031-07-31 09:00:00,,,,,C1,,,,,,,100.00,EUR
Stock split open,2031-08-01 09:00:00,US0079031078,AMD,AMD,,S1,20,54.25,USD,1.0850,,,0.00,EUR`;
    const { positions, trades, warnings } = parseTrading212CSV(csv);
    expect(trades).toHaveLength(1);
    expect(positions[0].shares).toBe(10);
    // Splits are outside the order whitelist: not applied, but never silent.
    expect(warnings?.some((w) => w.includes("stock-split"))).toBe(true);
  });

  it("reads the older 'Result (EUR)' / 'Total (EUR)' layout", () => {
    const OLD =
      "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Result (EUR),Total (EUR),Notes";
    const csv = `${OLD}
Market buy,2031-07-10 15:30:00,US0079031078,AMD,AMD,4,108.50,USD,1.0850,,400.00,
Market sell,2031-08-06 16:00:00,US0079031078,AMD,AMD,4,130.20,USD,1.0850,79.50,479.50,`;
    const { closedLots, accountCurrency, positions } = parseTrading212CSV(csv);
    expect(accountCurrency).toBe("EUR");
    expect(positions).toHaveLength(0);
    expect(closedLots).toHaveLength(1);
    expect(closedLots![0].realizedGain).toBe(79.5);
    expect(closedLots![0].currency).toBe("EUR");
  });

  it("warns instead of inventing a closed lot when a sell has no Result", () => {
    const csv = `${HEADER}
Market buy,2031-07-10 15:30:00,US0079031078,AMD,AMD,,A1,2,100,USD,1.0000,,,200.00,USD
Market sell,2031-07-12 15:30:00,US0079031078,AMD,AMD,,A2,2,110,USD,1.0000,,,220.00,USD`;
    const { closedLots, warnings } = parseTrading212CSV(csv);
    expect(closedLots).toHaveLength(0);
    expect(warnings?.[0]).toContain("no Result");
  });
});

describe("parseIBKRCSV", () => {
  it("parses open positions", () => {
    const csv = `Open Positions,Data,Summary,Stocks,USD,AAPL,100,,185.50,,18550.00,,0.00
Open Positions,Data,Summary,Stocks,USD,MSFT,50,,400.00,,20000.00,,0.00`;

    const { positions } = parseIBKRCSV(csv);

    expect(positions).toHaveLength(2);
    expect(positions[0].ticker).toBe("AAPL");
    expect(positions[0].shares).toBe(100);
    expect(positions[0].avgCost).toBe(185.5);
    expect(positions[0].currency).toBe("USD");
    expect(positions[1].ticker).toBe("MSFT");
    expect(positions[1].shares).toBe(50);
  });

  it("parses trades with buy/sell detection", () => {
    const csv = `Trades,Data,Order,Stocks,USD,AAPL,2029-01-15,10,185.50,,,-1.00,,
Trades,Data,Order,Stocks,USD,MSFT,2029-01-16,-5,400.00,,,-1.50,,`;

    const { trades } = parseIBKRCSV(csv);

    expect(trades).toHaveLength(2);
    expect(trades[0].ticker).toBe("AAPL");
    expect(trades[0].side).toBe("buy");
    expect(trades[0].shares).toBe(10);
    expect(trades[0].price).toBe(185.5);
    expect(trades[0].fees).toBe(1.0);

    expect(trades[1].ticker).toBe("MSFT");
    expect(trades[1].side).toBe("sell");
    expect(trades[1].shares).toBe(5);
  });

  it("handles BOM character", () => {
    const csv = `\uFEFFOpen Positions,Data,Summary,Stocks,USD,AAPL,100,,185.50,,18550.00,,0.00`;

    const { positions } = parseIBKRCSV(csv);
    expect(positions).toHaveLength(1);
    expect(positions[0].ticker).toBe("AAPL");
  });

  it("ignores non-matching lines", () => {
    const csv = `Statement,Header,Field Name,Field Value
Statement,Data,BrokerName,Interactive Brokers
Open Positions,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity,Mult,Cost Price
Open Positions,Data,Summary,Stocks,USD,AAPL,100,,185.50,,18550.00,,0.00
Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,DateTime,Quantity
Some Random,Line,That,Should,Be,Ignored`;

    const { positions, trades } = parseIBKRCSV(csv);
    expect(positions).toHaveLength(1);
    expect(trades).toHaveLength(0);
  });

  it("skips zero-quantity positions", () => {
    const csv = `Open Positions,Data,Summary,Stocks,USD,AAPL,0,,185.50,,0.00,,0.00`;
    const { positions } = parseIBKRCSV(csv);
    expect(positions).toHaveLength(0);
  });

  it("returns empty for empty CSV", () => {
    const { positions, trades } = parseIBKRCSV("");
    expect(positions).toHaveLength(0);
    expect(trades).toHaveLength(0);
  });

  it("handles trade date with comma format", () => {
    const csv = `Trades,Data,Order,Stocks,USD,AAPL,"2029-01-15, 10:30:00",10,185.50,,,-1.00,,`;

    const { trades } = parseIBKRCSV(csv);
    expect(trades).toHaveLength(1);
    // The replace(',', '') strips the comma before Date parsing
    expect(trades[0].executedAt).toBeInstanceOf(Date);
  });
});
