import { beforeEach, describe, expect, it, vi } from "vitest";

// The base currency of one user: reading it, and switching it with the stored history.

const userFindUnique = vi.fn();
const userUpdate = vi.fn(async () => ({}));
const executeRaw = vi.fn(async (..._a: unknown[]) => 1);
const order: string[] = [];
const tx = {
  $executeRaw: (...a: unknown[]) => {
    order.push("raw");
    return executeRaw(...a);
  },
  user: {
    update: (...a: unknown[]) => {
      order.push("user");
      return (userUpdate as (...x: unknown[]) => unknown)(...a);
    },
  },
};
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  },
}));
const getRate = vi.fn();
vi.mock("@/lib/services/forex", () => ({ getRate: (...a: unknown[]) => getRate(...a) }));

import { changeBaseCurrency, getBaseCurrency, RateUnavailableError } from "@/lib/services/baseCurrency";

beforeEach(() => {
  userFindUnique.mockReset();
  userUpdate.mockClear();
  executeRaw.mockClear();
  getRate.mockReset();
  order.length = 0;
});

describe("getBaseCurrency", () => {
  it("reads the stored currency", async () => {
    userFindUnique.mockResolvedValue({ baseCurrency: "GBP" });
    expect(await getBaseCurrency("u1")).toBe("GBP");
    expect(userFindUnique).toHaveBeenCalledWith({ where: { id: "u1" }, select: { baseCurrency: true } });
  });

  it("answers euro for an unknown user or an unexpected value", async () => {
    userFindUnique.mockResolvedValueOnce(null);
    expect(await getBaseCurrency("nobody")).toBe("EUR");
    userFindUnique.mockResolvedValueOnce({ baseCurrency: "XYZ" });
    expect(await getBaseCurrency("u1")).toBe("EUR");
  });
});

describe("changeBaseCurrency", () => {
  it("does nothing, and asks for no rate, when the currency stays", async () => {
    userFindUnique.mockResolvedValue({ baseCurrency: "EUR" });
    expect(await changeBaseCurrency("u1", "EUR")).toEqual({ from: "EUR", to: "EUR", rate: 1 });
    expect(getRate).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("changes nothing when there is no rate", async () => {
    userFindUnique.mockResolvedValue({ baseCurrency: "EUR" });
    getRate.mockResolvedValue(null);
    await expect(changeBaseCurrency("u1", "USD")).rejects.toBeInstanceOf(RateUnavailableError);
    expect(userUpdate).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("multiplies snapshots, cash flows and portfolio-value alerts by one rate, then stores the currency, in one transaction", async () => {
    userFindUnique.mockResolvedValue({ baseCurrency: "EUR" });
    getRate.mockResolvedValue(1.25);
    const out = await changeBaseCurrency("u1", "USD");
    expect(getRate).toHaveBeenCalledWith("EUR", "USD");
    expect(out).toEqual({ from: "EUR", to: "USD", rate: 1.25 });
    expect(order).toEqual(["raw", "raw", "raw", "user"]);
    const [snapshots, flows, alerts] = executeRaw.mock.calls.map((c) => ({ sql: (c[0] as string[]).join("?"), values: c.slice(1) }));
    expect(snapshots.sql).toContain("UPDATE portfolio_snapshots");
    expect(snapshots.sql).toContain("total_value");
    expect(snapshots.sql).toContain("total_cost");
    expect(snapshots.sql).toContain("cash_flow");
    expect(snapshots.values).toEqual([1.25, 1.25, 1.25, "u1"]);
    expect(flows.sql).toContain("UPDATE cash_flows");
    expect(flows.values).toEqual([1.25, "u1"]);
    expect(alerts.sql).toContain("UPDATE alerts");
    expect(alerts.sql).toContain("condition IN ('PORTFOLIO_VALUE_ABOVE', 'PORTFOLIO_VALUE_BELOW')");
    expect(alerts.values).toEqual([1.25, "u1"]);
    expect(userUpdate).toHaveBeenCalledWith({ where: { id: "u1" }, data: { baseCurrency: "USD" } });
  });

  it("only ever touches the books of that user", async () => {
    userFindUnique.mockResolvedValue({ baseCurrency: "USD" });
    getRate.mockResolvedValue(0.8);
    await changeBaseCurrency("u9", "GBP");
    expect(executeRaw).toHaveBeenCalledTimes(3);
    for (const call of executeRaw.mock.calls) {
      expect((call[0] as string[]).join("?")).toMatch(/WHERE [^;]*user_id = \?/);
      expect(call).toContain("u9");
    }
  });
});
