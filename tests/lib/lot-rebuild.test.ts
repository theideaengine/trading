import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  rebuildGuard,
  HAND_ENTERED_LOT,
  TRADE_DERIVED_LOT,
  MANUAL_PORTFOLIO_MESSAGE,
  SYNCED_PORTFOLIO_MESSAGE,
} from "@/lib/services/lotGuard";

vi.mock("@/lib/auth", () => ({
  verifyAuth: vi.fn(async () => ({
    userId: "u1",
    user: { id: "u1", email: "t@example.com", name: null, role: "USER" },
  })),
}));

// Extend the shared Prisma mock (tests/setup.ts) with what the rebuild uses.
const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $transaction: ReturnType<typeof vi.fn>;
};
const tx = {
  lot: { count: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
};

beforeEach(() => {
  vi.clearAllMocks();
  db.portfolio.findFirst = vi.fn();
  db.lot = { count: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() };
  db.trade = { findMany: vi.fn() };
  db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  tx.lot.count.mockResolvedValue(0);
  tx.lot.deleteMany.mockResolvedValue({ count: 0 });
  tx.lot.createMany.mockImplementation(async ({ data }: { data: unknown[] }) => ({
    count: data.length,
  }));
});

function post(body: unknown) {
  return new NextRequest("http://localhost:3173/api/lots", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function callPost(body: unknown) {
  const { POST } = await import("@/app/api/lots/route");
  const res = await POST(post(body));
  return { status: res.status, json: await res.json() };
}

describe("rebuildGuard — broker-synced books (2031-11-10)", () => {
  it("refuses T212 and IBKR books without touching the DB, any case", async () => {
    for (const b of ["T212", "IBKR", "t212"]) {
      expect(await rebuildGuard("p1", b)).toBe(SYNCED_PORTFOLIO_MESSAGE);
    }
    expect(db.lot.count).not.toHaveBeenCalled();
  });
});

describe("rebuildGuard", () => {
  it("refuses a manual portfolio without touching the DB", async () => {
    expect(await rebuildGuard("p1", "manual")).toBe(MANUAL_PORTFOLIO_MESSAGE);
    expect(db.lot.count).not.toHaveBeenCalled();
  });

  it("refuses when hand-entered lots (no trade ids) exist", async () => {
    db.lot.count.mockResolvedValue(5);
    const msg = await rebuildGuard("p1", "trading212");
    expect(msg).toContain("5 lot(s)");
    expect(db.lot.count).toHaveBeenCalledWith({
      where: { portfolioId: "p1", tradeId: null, closeTradeId: null },
    });
  });

  it("allows a portfolio whose lots all came from trades", async () => {
    db.lot.count.mockResolvedValue(0);
    expect(await rebuildGuard("p1", "csv")).toBeNull();
  });

  it("defines hand-entered as BOTH ids null (orphan-sell lots keep closeTradeId)", () => {
    expect(HAND_ENTERED_LOT).toEqual({ tradeId: null, closeTradeId: null });
    expect(TRADE_DERIVED_LOT).toEqual({
      OR: [{ tradeId: { not: null } }, { closeTradeId: { not: null } }],
    });
  });
});

describe("POST /api/lots (rebuild)", () => {
  it("409 for a manual portfolio — nothing deleted", async () => {
    db.portfolio.findFirst.mockResolvedValue({ id: "p1", broker: "manual" });
    const { status, json } = await callPost({ portfolioId: "p1" });
    expect(status).toBe(409);
    expect(json.error).toContain("manual portfolio");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.lot.deleteMany).not.toHaveBeenCalled();
  });

  it("409 when the portfolio holds hand-entered broker lots", async () => {
    db.portfolio.findFirst.mockResolvedValue({ id: "p1", broker: "trading212" });
    db.lot.count.mockResolvedValue(2);
    const { status, json } = await callPost({ portfolioId: "p1", method: "FIFO" });
    expect(status).toBe(409);
    expect(json.error).toContain("2 lot(s)");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("re-checks inside the transaction and refuses if a hand lot appeared", async () => {
    db.portfolio.findFirst.mockResolvedValue({ id: "p1", broker: "trading212" });
    db.lot.count.mockResolvedValue(0);
    db.trade.findMany.mockResolvedValue([
      { id: "t1", ticker: "AAPL", side: "buy", shares: 1, price: 100, fees: 0, currency: "USD", executedAt: new Date("2031-01-02") },
    ]);
    tx.lot.count.mockResolvedValue(1);
    const { status } = await callPost({ portfolioId: "p1" });
    expect(status).toBe(409);
    expect(tx.lot.deleteMany).not.toHaveBeenCalled();
    expect(tx.lot.createMany).not.toHaveBeenCalled();
  });

  it("replaces only trade-derived lots, atomically", async () => {
    db.portfolio.findFirst.mockResolvedValue({ id: "p1", broker: "csv" });
    db.lot.count.mockResolvedValue(0);
    db.trade.findMany.mockResolvedValue([
      { id: "t1", ticker: "AAPL", side: "BUY", shares: 10, price: 100, fees: 1, currency: "USD", executedAt: new Date("2031-01-02") },
      { id: "t2", ticker: "AAPL", side: "SELL", shares: 4, price: 150, fees: 1, currency: "USD", executedAt: new Date("2031-02-02") },
    ]);
    const { status, json } = await callPost({ portfolioId: "p1", method: "FIFO" });
    expect(status).toBe(200);
    expect(json.data.lotsCreated).toBe(2); // 4 closed + 6 open
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.lot.deleteMany).toHaveBeenCalledWith({
      where: { portfolioId: "p1", ...TRADE_DERIVED_LOT },
    });
    // the unscoped global delete must never run
    expect(db.lot.deleteMany).not.toHaveBeenCalled();
  });

  it("400 on a bad method", async () => {
    const { status } = await callPost({ portfolioId: "p1", method: "HIFO" });
    expect(status).toBe(400);
  });
});

describe("POST /api/lots (rebuild) — fractional shares (review 2031-11-20)", () => {
  it("a sell made of two fills that add up to the lot leaves NO float-dust open lot", async () => {
    db.portfolio.findFirst.mockResolvedValue({ id: "p1", broker: "csv" });
    db.lot.count.mockResolvedValue(0);
    // 13.3 − 7.1234 = 6.1766000000000005 in floating point; the second sell is 6.1766.
    expect(13.3 - 7.1234).not.toBe(6.1766);
    db.trade.findMany.mockResolvedValue([
      { id: "t1", ticker: "TSM", side: "BUY", shares: 13.3, price: 100, fees: 0, currency: "EUR", executedAt: new Date("2031-01-02") },
      { id: "t2", ticker: "TSM", side: "SELL", shares: 7.1234, price: 110, fees: 0, currency: "EUR", executedAt: new Date("2031-02-02") },
      { id: "t3", ticker: "TSM", side: "SELL", shares: 6.1766, price: 120, fees: 0, currency: "EUR", executedAt: new Date("2031-03-02") },
    ]);
    const { status, json } = await callPost({ portfolioId: "p1", method: "FIFO" });
    expect(status).toBe(200);
    expect(json.data.openLots).toBe(0);
    expect(json.data.closedLots).toBe(2);
    const data = tx.lot.createMany.mock.calls[0][0].data as Array<{ status: string }>;
    expect(data.filter((l) => l.status === "OPEN")).toHaveLength(0);
  });
});

describe("GET /api/lots — paging parameters (review 2031-11-20)", () => {
  it("a non-numeric page or limit falls back to the defaults instead of a 500", async () => {
    db.lot.findMany = vi.fn().mockResolvedValue([]);
    db.lot.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/lots/route");
    const res = await GET(new NextRequest("http://localhost:3173/api/lots?page=abc&limit=xyz"));
    expect(res.status).toBe(200);
    const first = db.lot.findMany.mock.calls[0][0] as { skip: number; take: number };
    expect(first.skip).toBe(0);
    expect(first.take).toBe(50);
  });
});
