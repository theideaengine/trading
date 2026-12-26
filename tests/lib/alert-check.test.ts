import { beforeEach, describe, expect, it, vi } from "vitest";

// checkAlerts: which alerts fire, what is written, what is sent. The database, the quote
// source, the FX source and Telegram are replaced.

const findMany = vi.fn();
const update = vi.fn(async () => ({}));
const portfolioFindMany = vi.fn(async () => []);
vi.mock("@/lib/prisma", () => ({
  prisma: { alert: { findMany: (...a: unknown[]) => findMany(...a), update: (...a: unknown[]) => update(...a) }, portfolio: { findMany: (...a: unknown[]) => portfolioFindMany(...a) } },
}));

const getQuote = vi.fn();
vi.mock("@/lib/services/yahooFinance", () => ({ getQuote: (...a: unknown[]) => getQuote(...a) }));
let userBase = "EUR";
vi.mock("@/lib/services/baseCurrency", () => ({ getBaseCurrency: async () => userBase }));
const getRate = vi.fn();
vi.mock("@/lib/services/forex", () => ({ getRate: (...a: unknown[]) => getRate(...a) }));
const sendAlert = vi.fn(async () => true);
vi.mock("@/lib/services/telegram", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/telegram")>()),
  sendAlert: (...a: unknown[]) => sendAlert(...a),
}));
vi.mock("@/lib/services/risk/data", () => ({
  fetchEvents: vi.fn(),
  loadEvents: vi.fn(async () => new Map()),
  mergeEventPayload: vi.fn(),
}));

import { checkAlerts } from "@/lib/services/alertCheck";

const NOW = new Date("2031-06-15T12:00:00Z");
const alert = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  userId: "u1",
  ticker: "AAPL",
  condition: "PRICE_ABOVE",
  threshold: 200,
  isActive: true,
  triggered: false,
  triggeredAt: null,
  cooldownMinutes: 60,
  notifyTelegram: true,
  ...over,
});

beforeEach(() => {
  findMany.mockReset();
  update.mockClear();
  getQuote.mockReset();
  getRate.mockReset();
  userBase = "EUR";
  sendAlert.mockClear();
  portfolioFindMany.mockReset().mockResolvedValue([]);
});

describe("checkAlerts", () => {
  it("does nothing when there are no active alerts", async () => {
    findMany.mockResolvedValue([]);
    expect(await checkAlerts({ now: NOW })).toEqual({ checked: 0, triggered: 0, alerts: [] });
    expect(getQuote).not.toHaveBeenCalled();
  });

  it("limits the query to one user when asked", async () => {
    findMany.mockResolvedValue([]);
    await checkAlerts({ userId: "u1", now: NOW });
    expect(findMany.mock.calls[0][0].where.userId).toBe("u1");
  });

  it("fires a price-above alert, stores it and sends a message", async () => {
    findMany.mockResolvedValue([alert()]);
    getQuote.mockResolvedValue({ price: 205, changePercent: 1 });
    const r = await checkAlerts({ now: NOW });
    expect(r.triggered).toBe(1);
    expect(r.alerts[0]).toMatchObject({ id: "a1", ticker: "AAPL", currentPrice: 205 });
    expect(update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { triggered: true, triggeredAt: NOW, lastCheckedAt: NOW } });
    expect(sendAlert).toHaveBeenCalledTimes(1);
    expect(String(sendAlert.mock.calls[0][0])).toContain("Alert: AAPL");
  });

  it("stays quiet below the threshold", async () => {
    findMany.mockResolvedValue([alert()]);
    getQuote.mockResolvedValue({ price: 199.99, changePercent: 0 });
    const r = await checkAlerts({ now: NOW });
    expect(r.triggered).toBe(0);
    expect(update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { lastCheckedAt: NOW } }); // checked, not fired
    expect(sendAlert).not.toHaveBeenCalled();
  });

  it("does not send a message when Telegram is off for the alert", async () => {
    findMany.mockResolvedValue([alert({ notifyTelegram: false })]);
    getQuote.mockResolvedValue({ price: 250, changePercent: 0 });
    expect((await checkAlerts({ now: NOW })).triggered).toBe(1);
    expect(sendAlert).not.toHaveBeenCalled();
  });

  it("handles price-below and the two daily-change conditions", async () => {
    findMany.mockResolvedValue([
      alert({ id: "b", condition: "PRICE_BELOW", threshold: 150 }),
      alert({ id: "c", condition: "PCT_CHANGE_UP", threshold: 5 }),
      alert({ id: "d", condition: "PCT_CHANGE_DOWN", threshold: 3 }),
    ]);
    getQuote.mockResolvedValue({ price: 140, changePercent: -3.5 });
    const r = await checkAlerts({ now: NOW });
    expect(r.alerts.map((a) => a.id).sort()).toEqual(["b", "d"]);
  });

  it("skips an alert whose ticker has no quote", async () => {
    findMany.mockResolvedValue([alert()]);
    getQuote.mockResolvedValue(null);
    expect((await checkAlerts({ now: NOW })).triggered).toBe(0);
  });

  it("respects the cooldown of an alert that fired before", async () => {
    const recent = new Date(NOW.getTime() - 30 * 60_000);
    const old = new Date(NOW.getTime() - 3 * 3600_000);
    findMany.mockResolvedValue([
      alert({ id: "recent", triggered: true, triggeredAt: recent, cooldownMinutes: 120 }),
      alert({ id: "old", triggered: true, triggeredAt: old, cooldownMinutes: 120 }),
    ]);
    getQuote.mockResolvedValue({ price: 300, changePercent: 0 });
    const r = await checkAlerts({ now: NOW });
    expect(r.alerts.map((a) => a.id)).toEqual(["old"]);
  });

  it("values a portfolio alert in the user's base currency", async () => {
    findMany.mockResolvedValue([alert({ id: "p", ticker: "PORTFOLIO", condition: "PORTFOLIO_VALUE_ABOVE", threshold: 1500 })]);
    portfolioFindMany.mockResolvedValue([
      { baseCurrency: "EUR", positions: [{ marketValue: 1000, shares: 1, currentPrice: 1, avgCost: 1, currency: "EUR" }, { marketValue: 600, shares: 1, currentPrice: 1, avgCost: 1, currency: "USD" }] },
    ] as never);
    getRate.mockResolvedValue(0.5); // 600 USD = 300 EUR
    const r = await checkAlerts({ now: NOW });
    expect(r.triggered).toBe(0); // 1300 < 1500
    getRate.mockResolvedValue(1);
    const r2 = await checkAlerts({ now: NOW });
    expect(r2.alerts[0].currentPrice).toBe(1600);
  });

  it("converts into a dollar base, not into the currency of each book", async () => {
    userBase = "USD";
    findMany.mockResolvedValue([alert({ id: "p", ticker: "PORTFOLIO", condition: "PORTFOLIO_VALUE_ABOVE", threshold: 1500 })]);
    portfolioFindMany.mockResolvedValue([
      { baseCurrency: "EUR", positions: [{ marketValue: 1000, shares: 1, currentPrice: 1, avgCost: 1, currency: "EUR" }, { marketValue: 600, shares: 1, currentPrice: 1, avgCost: 1, currency: "USD" }] },
    ] as never);
    getRate.mockImplementation(async (from: string, to: string) => (from === "EUR" && to === "USD" ? 1.1 : null));
    const r = await checkAlerts({ now: NOW });
    expect(getRate).toHaveBeenCalledWith("EUR", "USD");
    expect(r.alerts[0].currentPrice).toBeCloseTo(1100 + 600, 6);
  });

  it("skips a portfolio alert when an exchange rate is missing instead of guessing 1.0", async () => {
    findMany.mockResolvedValue([alert({ ticker: "PORTFOLIO", condition: "PORTFOLIO_VALUE_BELOW", threshold: 1_000_000 })]);
    portfolioFindMany.mockResolvedValue([
      { baseCurrency: "EUR", positions: [{ marketValue: 100, shares: 1, currentPrice: 1, avgCost: 1, currency: "USD" }] },
    ] as never);
    getRate.mockResolvedValue(null);
    expect((await checkAlerts({ now: NOW })).triggered).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });
});
