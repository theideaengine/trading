import { describe, it, expect, vi } from "vitest";

const getRate = vi.fn(async (_from: string, _to: string): Promise<number | null> => null);
vi.mock("@/lib/services/forex", () => ({ getRate: (from: string, to: string) => getRate(from, to) }));

import {
  t212Symbol,
  mapT212,
  flexElements,
  parseFlexStatement,
  flexAccountCurrency,
  applySnapshot,
  flexDateTime,
  mapT212Flows,
  mapT212Orders,
  mapT212Dividends,
  writeHistory,
} from "@/lib/services/brokerSync";

describe("t212Symbol", () => {
  it("strips the T212 suffixes", () => {
    expect(t212Symbol("QQD_US_EQ")).toBe("QQD");
    expect(t212Symbol("QQE_US_EQ")).toBe("QQE");
    expect(t212Symbol("ASMLa_EQ")).toBe("ASML");
    expect(t212Symbol("VETFd_EQ")).toBe("VETF");
  });
});

describe("mapT212", () => {
  // Synthetic numbers in the shape of the live summary + positions reply (shape checked
  // 23.09.2031). Nothing here is a real balance, position or price (2031-12-10).
  it("maps the live summary + positions shape", () => {
    const snap = mapT212(
      {
        currency: "EUR",
        totalValue: 10000.5,
        cash: { availableToTrade: 100.25 },
        investments: { currentValue: 9900.25 },
      },
      [
        {
          instrument: { ticker: "ABC_US_EQ", currency: "USD" },
          quantity: 10.12345678,
          averagePricePaid: 100.12345678,
          currentPrice: 101.5,
          walletImpact: { currentValue: 900.75, unrealizedProfitLoss: 7.5 },
        },
        { instrument: { ticker: "X_US_EQ" }, quantity: 0 },
      ],
      new Date("2031-09-23T05:00:00Z"),
    );
    expect(snap.cash).toBe(100.25);
    expect(snap.accountValue).toBe(10000.5);
    expect(snap.positions).toHaveLength(1);
    expect(snap.positions[0]).toMatchObject({
      ticker: "ABC",
      shares: 10.12345678,
      currency: "USD",
      marketValue: 900.75,
      unrealizedPnl: 7.5,
    });
  });
});

// Synthetic Flex report: a made-up account id (U0000000) and made-up amounts in the
// real attribute layout. Never paste a real report here — tests go to the public repo.
const FLEX = `<FlexQueryResponse queryName="test-query" type="AF">
<FlexStatements count="1">
<FlexStatement accountId="U0000000" fromDate="20300923" toDate="20310922" period="Last365CalendarDays" whenGenerated="20310923;101500">
<CashReport>
<CashReportCurrency accountId="U0000000" currency="BASE_SUMMARY" endingCash="1000.5" />
<CashReportCurrency accountId="U0000000" currency="EUR" endingCash="1000.5" />
</CashReport>
<OpenPositions>
<OpenPosition accountId="U0000000" assetCategory="STK" symbol="QQA" currency="USD" fxRateToBase="0.9" position="10" markPrice="100" positionValue="1000" costBasisPrice="99.5" fifoPnlUnrealized="5" />
<OpenPosition accountId="U0000000" assetCategory="STK" symbol="QQB" currency="USD" fxRateToBase="0.9" position="5" markPrice="200" positionValue="1000" costBasisPrice="201.125" fifoPnlUnrealized="-5.63" />
</OpenPositions>
<Trades>
<Trade assetCategory="STK" symbol="QQC" currency="USD" fxRateToBase="0.9" tradeID="1390" tradeDate="20310922" quantity="-10" tradePrice="100.5" ibCommission="-1.25" fifoPnlRealized="-3.5" openCloseIndicator="C" levelOfDetail="EXECUTION" />
<Trade assetCategory="STK" symbol="QQC" currency="USD" fxRateToBase="0.9" tradeID="1389" tradeDate="20310922" quantity="10" tradePrice="100.6" ibCommission="-1" fifoPnlRealized="0" openCloseIndicator="O" levelOfDetail="EXECUTION" />
<Trade assetCategory="CASH" symbol="EUR.USD" currency="USD" tradeID="1" tradeDate="20310922" fifoPnlRealized="0.5" openCloseIndicator="C" levelOfDetail="EXECUTION" />
</Trades>
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

describe("flexElements", () => {
  it("reads attributes and decodes entities", () => {
    const [el] = flexElements(`<X a="1" b="R&amp;D" />`, "X");
    expect(el).toEqual({ a: "1", b: "R&D" });
  });
  it("does not match a longer tag name", () => {
    expect(flexElements(`<Trades><Trade a="1"/></Trades>`, "Trade")).toHaveLength(1);
  });
});

describe("parseFlexStatement", () => {
  const snap = parseFlexStatement(FLEX);

  it("takes cash from the base-currency summary", () => {
    expect(snap.cash).toBe(1000.5);
    expect(snap.accountId).toBe("U0000000");
    expect(snap.asOf.slice(0, 10)).toBe("2031-09-22");
  });

  it("maps positions and converts value to EUR", () => {
    expect(snap.positions.map((p) => p.ticker)).toEqual(["QQA", "QQB"]);
    expect(snap.positions[0].avgCost).toBe(99.5);
    expect(snap.positions[1].avgCost).toBe(201.125);
    expect(snap.positions[0].marketValue).toBeCloseTo(1000 * 0.9, 2);
    expect(snap.accountValue).toBeCloseTo(1000.5 + (1000 + 1000) * 0.9, 2);
  });

  it("turns only closing stock executions into realized lots, in EUR", () => {
    expect(snap.lots).toHaveLength(1);
    expect(snap.lots[0]).toMatchObject({
      closeTradeId: "ibkr:1390",
      ticker: "QQC",
      shares: 10,
    });
    expect(snap.lots[0].realizedGain).toBeCloseTo(-3.5 * 0.9, 3);
    expect(snap.lots[0].closeDate.toISOString().slice(0, 10)).toBe("2031-09-22");
  });

  it("parses the real (empty) report shape without error", () => {
    const empty = parseFlexStatement(
      `<FlexQueryResponse><FlexStatements count="1"><FlexStatement accountId="U1" toDate="20310921"><CashReport><CashReportCurrency currency="BASE_SUMMARY" endingCash="10.02"/></CashReport><OpenPositions></OpenPositions><Trades></Trades></FlexStatement></FlexStatements></FlexQueryResponse>`,
    );
    expect(empty.positions).toEqual([]);
    expect(empty.cash).toBe(10.02);
  });

  it("names the account currency: from the report, a rate of 1, or the cash that equals the summary", () => {
    const report = (inner: string) => `<FlexQueryResponse><FlexStatement accountId="U1" toDate="20310921">${inner}</FlexStatement></FlexQueryResponse>`;
    const cash = (rows: Array<[string, string]>) => rows.map(([c, v]) => `<CashReportCurrency currency="${c}" endingCash="${v}" />`).join("");
    expect(flexAccountCurrency(report('<AccountInformation accountId="U1" currency="USD" />'))).toBe("USD");
    expect(flexAccountCurrency(report('<OpenPosition symbol="A" currency="GBP" fxRateToBase="1" /><OpenPosition symbol="B" currency="USD" fxRateToBase="0.8" />'))).toBe("GBP");
    expect(flexAccountCurrency(report(cash([["BASE_SUMMARY", "50.5"], ["USD", "50.5"]])))).toBe("USD");
    expect(flexAccountCurrency(report(cash([["BASE_SUMMARY", "90"], ["USD", "50"], ["EUR", "45"]])))).toBeNull();
    expect(flexAccountCurrency(report(cash([["BASE_SUMMARY", "0"], ["USD", "0"]])))).toBeNull();
  });

  it("keeps a dollar account in dollars and converts only the foreign rows", () => {
    const usd = parseFlexStatement(`<FlexQueryResponse><FlexStatement accountId="U1" toDate="20310921">
<AccountInformation accountId="U1" currency="USD" />
<CashReportCurrency currency="BASE_SUMMARY" endingCash="100" />
<OpenPosition assetCategory="STK" symbol="QQA" currency="USD" position="10" markPrice="10" positionValue="100" costBasisPrice="9" fifoPnlUnrealized="10" />
<OpenPosition assetCategory="STK" symbol="QQE" currency="EUR" fxRateToBase="1.25" position="2" markPrice="40" positionValue="80" costBasisPrice="30" fifoPnlUnrealized="20" />
<CashTransaction currency="EUR" fxRateToBase="1.25" type="Deposits/Withdrawals" amount="1000" transactionID="1" dateTime="20310301" />
</FlexStatement></FlexQueryResponse>`);
    expect(usd.currency).toBe("USD");
    expect(usd.positions.map((p) => p.marketValue)).toEqual([100, 100]);
    expect(usd.accountValue).toBe(300);
    expect(usd.flows[0].amount).toBe(1250);
    expect(usd.notes).toBeUndefined();
  });

  it("stops when a foreign row has no rate, and says so when the account currency is a guess", () => {
    const report = (rate: string) => `<FlexQueryResponse><FlexStatement accountId="U1" toDate="20310921">
<OpenPosition assetCategory="STK" symbol="QQA" currency="USD" ${rate} position="1" markPrice="10" positionValue="10" /></FlexStatement></FlexQueryResponse>`;
    expect(() => parseFlexStatement(report(""))).toThrow(/no rate from USD to EUR/);
    const guess = parseFlexStatement(report('fxRateToBase="0.9"'));
    expect(guess.currency).toBe("EUR");
    expect(guess.notes?.[0]).toMatch(/euro assumed/);
  });

  it("rejects a response with no statement", () => {
    expect(() => parseFlexStatement("<FlexStatementResponse/>")).toThrow();
  });
});

// ─── 2031-10-18: executions → trades, cash flows ─────────────────────────────

describe("parseFlexStatement executions (F2)", () => {
  const snap = parseFlexStatement(FLEX);

  it("maps every STK execution to a trade with id ibkr:<tradeID>, side from the sign", () => {
    expect(snap.trades.map((t) => t.id)).toEqual(["ibkr:1390", "ibkr:1389"]);
    expect(snap.trades[0]).toMatchObject({ ticker: "QQC", side: "SELL", shares: 10, price: 100.5, currency: "USD" });
    expect(snap.trades[0].fees).toBeCloseTo(1.25, 6);
    expect(snap.trades[1].side).toBe("BUY");
    expect(snap.trades[1].executedAt.toISOString().slice(0, 10)).toBe("2031-09-22");
  });

  it("skips FX conversions (assetCategory CASH)", () => {
    expect(snap.trades.some((t) => t.ticker === "EUR.USD")).toBe(false);
  });

  it("no Cash Transactions section → no flows", () => {
    expect(snap.flows).toEqual([]);
  });
});

describe("flexDateTime", () => {
  it("reads the ;HHmmss part", () => {
    expect(flexDateTime("20310605;071203").toISOString()).toBe("2031-06-05T07:12:03.000Z");
    expect(flexDateTime("20310605").toISOString()).toBe("2031-06-05T00:00:00.000Z");
  });
});

describe("IBKR cash transactions", () => {
  const body = `<FlexQueryResponse><FlexStatements count="1"><FlexStatement accountId="U1" toDate="20310921">
<CashTransactions>
<CashTransaction currency="EUR" type="Deposits/Withdrawals" amount="5000" transactionID="900" dateTime="20310301;101500" description="CASH RECEIPTS" levelOfDetail="DETAIL" />
<CashTransaction currency="USD" fxRateToBase="0.9" type="Deposits/Withdrawals" amount="-1000" transactionID="901" dateTime="20310401" levelOfDetail="DETAIL" />
<CashTransaction currency="USD" fxRateToBase="0.9" type="Dividends" amount="12" transactionID="902" dateTime="20310402" />
<CashTransaction currency="BASE_SUMMARY" type="Deposits/Withdrawals" amount="4100" transactionID="903" dateTime="20310402" />
</CashTransactions></FlexStatement></FlexStatements></FlexQueryResponse>`;
  const snap = parseFlexStatement(body);

  it("keeps deposits/withdrawals only, converted to EUR", () => {
    expect(snap.flows).toHaveLength(2);
    expect(snap.flows[0]).toMatchObject({ externalId: "ibkr:900", amount: 5000 });
    expect(snap.flows[0].date.toISOString().slice(0, 10)).toBe("2031-03-01");
    expect(snap.flows[1].amount).toBeCloseTo(-900, 9);
  });
});

describe("mapT212Flows", () => {
  it("signs deposits + / withdrawals −, drops fees and rows without a reference", () => {
    const flows = mapT212Flows([
      { type: "DEPOSIT", amount: 20000, reference: "r1", dateTime: "2031-07-02T09:00:00Z" },
      { type: "WITHDRAW", amount: -500, reference: "r2", dateTime: "2031-08-02T09:00:00Z" },
      { type: "FEE", amount: -1, reference: "r3", dateTime: "2031-08-02T09:00:00Z" },
      { type: "DEPOSIT", amount: 10, dateTime: "2031-08-02T09:00:00Z" },
    ]);
    expect(flows.map((f) => [f.externalId, f.amount])).toEqual([
      ["t212:r1", 20000],
      ["t212:r2", -500],
    ]);
  });
});

describe("writeHistory (idempotent)", () => {
  it("upserts executions by broker id and inserts flows with skipDuplicates", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    const upsert = vi.fn((args: unknown) => args);
    const createMany = vi.fn(async () => ({ count: 1 }));
    p.trade = { upsert, createMany: vi.fn() };
    p.cashFlow = { createMany };
    p.$transaction = vi.fn(async (ops: unknown[]) => ops);

    const snap = parseFlexStatement(FLEX);
    const r1 = await writeHistory("book-ibkr", { trades: snap.trades, flows: [
      { externalId: "ibkr:900", date: new Date("2031-03-01T00:00:00Z"), amount: 5000, note: null },
    ] });
    expect(r1).toEqual({ tradesWritten: 2, flowsAdded: 1, dividendsWritten: 0 });
    const first = upsert.mock.calls[0][0] as { where: { id: string }; create: { portfolioId: string }; update: Record<string, unknown> };
    expect(first.where).toEqual({ id: "ibkr:1390" });
    expect(first.create.portfolioId).toBe("book-ibkr");
    // An update never moves a trade to another book.
    expect("portfolioId" in first.update).toBe(false);
    expect((createMany.mock.calls[0] as unknown as [{ skipDuplicates: boolean }])[0].skipDuplicates).toBe(true);

    const r2 = await writeHistory("book-ibkr", { trades: [], flows: [] });
    expect(r2).toEqual({ tradesWritten: 0, flowsAdded: 0, dividendsWritten: 0 });
  });

});

describe("applySnapshot in an account that is not in euro", () => {
  it("creates the book, its lots and its cash flows in the right currency", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    const book = vi.fn(async (_a: { data: Record<string, unknown> }) => ({ id: "b1" }));
    const update = vi.fn(async (_a: { data: Record<string, unknown> }) => ({}));
    const lotCreate = vi.fn(async (_a: { data: Record<string, unknown> }) => ({}));
    const flows = vi.fn(async (_a: { data: { externalId: string; amount: number }[] }) => ({ count: 2 }));
    p.portfolio = { findFirst: vi.fn(async () => null), create: book, update };
    p.position = { count: vi.fn(async () => 0), deleteMany: vi.fn(), createMany: vi.fn() };
    p.user = { findUnique: vi.fn(async () => ({ baseCurrency: "GBP" })) };
    p.cashFlow = { createMany: flows };
    p.lot = { findFirst: vi.fn(async () => null), create: lotCreate };
    p.$transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(p));
    getRate.mockImplementation(async (from) => (from === "USD" ? 0.8 : from === "EUR" ? 0.9 : null));
    const day = new Date("2031-03-01T00:00:00Z");
    const flow = (externalId: string, amount: number, currency?: string) => ({ externalId, date: day, amount, note: null, ...(currency ? { currency } : {}) });
    const r = await applySnapshot("u1", "Trading212 Invest", "T212", {
      accountId: null, cash: 10, accountValue: 110, currency: "USD", asOf: "2031-03-02T00:00:00Z", positions: [], trades: [],
      lots: [{ closeTradeId: "x:1", ticker: "QQA", shares: 1, closeDate: day, closePrice: 5, closeFees: 0, realizedGain: 2 }],
      flows: [flow("t212:1", 1000), flow("t212:2", -100, "EUR"), flow("t212:3", 50, "CHF")],
    });
    expect(book.mock.calls[0][0].data).toMatchObject({ accountCurrency: "USD", baseCurrency: "USD" });
    expect(update.mock.calls[0][0].data).toEqual({ cash: 10, accountValue: 110, accountCurrency: "USD" });
    expect(lotCreate.mock.calls[0][0].data).toMatchObject({ currency: "USD", realizedGain: 2 });
    expect(flows.mock.calls[0][0].data.map((f) => [f.externalId, f.amount])).toEqual([["t212:1", 800], ["t212:2", -90]]);
    expect(r.message).toContain("no CHF to GBP rate");
  });
});

describe("syncBrokers cron mode (createBooks: false, 2031-10-19)", () => {
  it("skips a broker whose book the user does not have — no fetch, no create", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    const create = vi.fn();
    p.portfolio = { findFirst: vi.fn(async () => null), create };
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { syncBrokers } = await import("@/lib/services/brokerSync");
    const results = await syncBrokers("someone-else", { createBooks: false });
    expect(results.map((r) => r.ok)).toEqual([false, false]);
    expect(results.every((r) => /never creates/.test(r.message ?? ""))).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("isBrokerSyncOwner (owner guard)", () => {
  it("BROKER_SYNC_OWNER_ID set → only that user id, no DB lookup", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    const findMany = vi.fn(async () => [{ userId: "book-owner" }]);
    p.portfolio = { findMany };
    process.env.BROKER_SYNC_OWNER_ID = " owner-1 ";
    const { isBrokerSyncOwner } = await import("@/lib/services/brokerSync");
    expect(await isBrokerSyncOwner("owner-1")).toBe(true);
    expect(await isBrokerSyncOwner("book-owner")).toBe(false);
    expect(findMany).not.toHaveBeenCalled();
    delete process.env.BROKER_SYNC_OWNER_ID;
  });

  it("unset → only an administrator may sync; the demo user and plain users may not", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    delete process.env.BROKER_SYNC_OWNER_ID;
    const roles: Record<string, string> = { admin: "ADMIN", demo: "DEMO", plain: "USER" };
    p.user = { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (roles[where.id] ? { role: roles[where.id] } : null)) };
    const { isBrokerSyncOwner } = await import("@/lib/services/brokerSync");
    expect(await isBrokerSyncOwner("admin")).toBe(true);
    expect(await isBrokerSyncOwner("demo")).toBe(false);
    expect(await isBrokerSyncOwner("plain")).toBe(false);
    expect(await isBrokerSyncOwner("missing")).toBe(false);
  });
});

describe("brokerBookOwners (cron path)", () => {
  it("only sync-created books count; BROKER_SYNC_OWNER_ID narrows to that user", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    const findMany = vi.fn(async () => [{ userId: "owner-1" }]);
    p.portfolio = { findMany };
    const { brokerBookOwners } = await import("@/lib/services/brokerSync");

    delete process.env.BROKER_SYNC_OWNER_ID;
    await brokerBookOwners();
    const unset = (findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(unset.source).toEqual({ in: ["T212-API", "IBKR-API"] });
    expect(unset.userId).toBeUndefined();

    process.env.BROKER_SYNC_OWNER_ID = " owner-1 ";
    expect(await brokerBookOwners()).toEqual(["owner-1"]);
    const set = (findMany.mock.calls[1] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(set.userId).toBe("owner-1");
    expect(set.source).toEqual({ in: ["T212-API", "IBKR-API"] });
    delete process.env.BROKER_SYNC_OWNER_ID;
  });
});

// Synthetic fixtures in the shape of GET /api/v0/equity/history/orders + /dividends .
const ORDERS = [
  {
    order: { id: 1001, ticker: "ABC_US_EQ", status: "FILLED", side: "BUY", currency: "EUR", instrument: { ticker: "ABC_US_EQ", currency: "USD" } },
    fill: {
      id: 2001, quantity: 4.5, price: 100, type: "TRADE", filledAt: "2031-10-14T11:20:40.000Z",
      walletImpact: { currency: "EUR", fxRate: 1.1, netValue: 501, taxes: [{ name: "CURRENCY_CONVERSION_FEE", quantity: -1.2, currency: "EUR" }] },
    },
  },
  {
    order: { id: 1002, ticker: "XYZ_US_EQ", status: "FILLED", side: "SELL", instrument: { ticker: "XYZ_US_EQ", currency: "USD" } },
    fill: { id: 2002, quantity: -15, price: 52.25, type: "TRADE", filledAt: "2031-10-14T11:19:05.000Z", walletImpact: { currency: "EUR", fxRate: 1.12, taxes: [] } },
  },
  { order: { id: 1003, status: "CANCELLED", side: "BUY", instrument: { ticker: "ABC_US_EQ", currency: "USD" } } },
  {
    order: { id: 1004, status: "FILLED", side: "BUY", instrument: { ticker: "ABC_US_EQ", currency: "USD" } },
    fill: { id: 2004, quantity: 3, price: 0, type: "STOCK_SPLIT", filledAt: "2031-10-01T00:00:00Z" },
  },
  {
    order: { id: 1005, status: "FILLED", side: "BUY", instrument: { ticker: "VETFd_EQ", currency: "EUR" } },
    fill: { id: 2005, quantity: 2, price: 140.25, type: "TRADE", filledAt: "2031-08-01T10:00:00Z", walletImpact: { currency: "EUR", taxes: [{ quantity: -0.5, currency: "EUR" }] } },
  },
];

describe("mapT212Orders", () => {
  it("maps executed TRADE fills to trades with id t212:<order id>", () => {
    const trades = mapT212Orders(ORDERS);
    expect(trades.map((t) => t.id)).toEqual(["t212:1001", "t212:1002", "t212:1005"]);
    expect(trades[0]).toEqual({
      id: "t212:1001", ticker: "ABC", side: "BUY", shares: 4.5, price: 100, currency: "USD",
      fees: 1.32, // €1.20 × 1.1 USD per EUR — fee converted into the instrument currency
      executedAt: new Date("2031-10-14T11:20:40.000Z"),
    });
  });

  it("stores a sell as positive shares with side SELL", () => {
    const sell = mapT212Orders(ORDERS).find((t) => t.id === "t212:1002")!;
    expect(sell).toMatchObject({ side: "SELL", shares: 15, price: 52.25, fees: 0, ticker: "XYZ" });
  });

  it("skips cancelled orders and non-trade fills (splits)", () => {
    const ids = mapT212Orders(ORDERS).map((t) => t.id);
    expect(ids).not.toContain("t212:1003");
    expect(ids).not.toContain("t212:1004");
  });

  it("keeps an EUR-instrument fee as is", () => {
    expect(mapT212Orders(ORDERS).find((t) => t.id === "t212:1005")).toMatchObject({ ticker: "VETF", currency: "EUR", fees: 0.5 });
  });

  it("is deterministic — the same input gives the same ids (idempotent upsert)", () => {
    expect(mapT212Orders(ORDERS)).toEqual(mapT212Orders(ORDERS));
  });
});

describe("mapT212Dividends", () => {
  const DIVS = [
    { ticker: "ABC_US_EQ", instrument: { ticker: "ABC_US_EQ" }, reference: "ref-1", quantity: 8, amount: 4.4, amountInEuro: 4.1, currency: "EUR", grossAmountPerShare: 0.65, paidOn: "2031-09-25T14:05:30.000+03:00", type: "DIVIDEND" },
    { ticker: "XYZ_US_EQ", reference: "ref-2", quantity: 60, amount: 9.75, currency: "EUR", paidOn: "2031-04-16T13:40:10.000+03:00" },
    { ticker: "NOP_US_EQ", reference: "", quantity: 1, amount: 1, currency: "EUR", paidOn: "2031-04-24T00:00:00Z" },
    { ticker: "NOP_US_EQ", reference: "ref-4", quantity: 1, amount: 0, currency: "EUR", paidOn: "2031-04-24T00:00:00Z" },
  ];

  it("maps paid dividends to account-currency rows with id t212div:<reference>", () => {
    const rows = mapT212Dividends(DIVS, "EUR");
    expect(rows.map((r) => r.id)).toEqual(["t212div:ref-1", "t212div:ref-2"]);
    expect(rows[0]).toEqual({
      id: "t212div:ref-1", ticker: "ABC", shares: 8, currency: "EUR",
      netAmount: 4.4, grossAmount: 4.4, withholdingTax: 0, grossRate: 0.55,
      exDate: new Date("2031-09-25T11:05:30.000Z"), payDate: new Date("2031-09-25T11:05:30.000Z"),
    });
  });

  it("keeps the currency the broker names, and falls back to the account's", () => {
    const [named, fallback] = mapT212Dividends(
      [
        { ticker: "ABC_US_EQ", reference: "r1", quantity: 2, amount: 3, currency: "GBP", paidOn: "2031-04-16T00:00:00Z" },
        { ticker: "ABC_US_EQ", reference: "r2", quantity: 2, amount: 3, paidOn: "2031-04-16T00:00:00Z" },
      ],
      "USD",
    );
    expect([named.currency, fallback.currency]).toEqual(["GBP", "USD"]);
  });
});

describe("writeHistory dividends", () => {
  it("upserts dividends by id and never moves one to another book", async () => {
    const { prisma } = await import("@/lib/prisma");
    const p = prisma as unknown as Record<string, unknown>;
    const upsert = vi.fn((args: unknown) => args);
    p.dividend = { upsert };
    p.$transaction = vi.fn(async (ops: unknown[]) => ops);
    const rows = mapT212Dividends([{ ticker: "ABC_US_EQ", reference: "ref-1", quantity: 8, amount: 4.4, paidOn: "2031-09-25T11:05:30Z" }], "EUR");
    const r = await writeHistory("book-t212", { trades: [], flows: [], dividends: rows });
    expect(r).toEqual({ tradesWritten: 0, flowsAdded: 0, dividendsWritten: 1 });
    const call = upsert.mock.calls[0][0] as { where: { id: string }; create: { id: string; portfolioId: string }; update: Record<string, unknown> };
    expect(call.where).toEqual({ id: "t212div:ref-1" });
    expect(call.create).toMatchObject({ id: "t212div:ref-1", portfolioId: "book-t212" });
    expect("portfolioId" in call.update).toBe(false);
    expect("id" in call.update).toBe(false);
  });
});

describe("mapT212Orders — one order, several fills (seen live 2031-11-10; synthetic values here)", () => {
  const fill = (id: number, q: number, px: number, fee: number, at: string) => ({
    order: { id: 777, status: "FILLED", side: "SELL", instrument: { ticker: "ABC_US_EQ", currency: "USD" } },
    fill: { id, quantity: q, price: px, type: "TRADE", filledAt: at, walletImpact: { currency: "EUR", fxRate: 1.2, taxes: [{ quantity: -fee, currency: "EUR" }] } },
  });

  it("merges the fills into one trade: shares summed, price volume-weighted, fees summed, last fill time", () => {
    const trades = mapT212Orders([
      fill(1, -40, 100.5, 1.0, "2031-01-21T12:02:00.000Z"),
      fill(2, -0.12345678, 100.25, 0.5, "2031-01-21T12:02:01.000Z"),
    ]);
    expect(trades).toHaveLength(1);
    const t = trades[0];
    expect(t).toMatchObject({ id: "t212:777", side: "SELL", ticker: "ABC", currency: "USD", fees: 1.8 }); // (1.0 + 0.5) × 1.2
    expect(t.shares).toBeCloseTo(40.12345678, 8);
    expect(t.price).toBeCloseTo((40 * 100.5 + 0.12345678 * 100.25) / 40.12345678, 5);
    expect(t.executedAt).toEqual(new Date("2031-01-21T12:02:01.000Z"));
  });
});
