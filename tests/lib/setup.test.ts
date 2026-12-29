import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_ALERTS, DEMO_CASH_FLOWS, DEMO_DIVIDENDS, DEMO_LOTS, DEMO_POSITIONS, DEMO_TRADES, DEMO_WATCHLIST } from "@/lib/demo-data";

// First-run flow: needsSetup, createOwner and openDemo against a small in-memory fake of the
// Prisma client. Transactions run one after the other, like the advisory lock in the real code.

interface UserRow {
  id: string;
  email: string;
  role: string;
  passwordHash?: string;
  name?: string;
  baseCurrency?: string;
}

const db = {
  users: [] as UserRow[],
  watchlists: [] as unknown[],
  alerts: [] as unknown[],
  portfolios: [] as { id: string; data: { positions: { create: unknown[] } } }[],
  trades: [] as unknown[],
  lots: [] as unknown[],
  dividends: [] as unknown[],
  cashFlows: [] as unknown[],
  snapshots: [] as unknown[],
  scenarios: [] as { userId: string }[],
  entries: [] as { userId: string; screenshot: string | null }[],
  locks: 0,
};
let chain: Promise<unknown> = Promise.resolve();
let nextId = 1;

const isNotDemo = (where?: { role?: { not?: string } }) => (u: UserRow) => !where?.role?.not || u.role !== where.role.not;

const tx = {
  $executeRaw: vi.fn(async () => {
    db.locks++;
    return 1;
  }),
  user: {
    count: vi.fn(async ({ where }: { where?: { role?: { not?: string } } } = {}) => db.users.filter(isNotDemo(where)).length),
    findMany: vi.fn(async ({ where }: { where: { role: string } }) => db.users.filter((u) => u.role === where.role).map((u) => ({ id: u.id }))),
    deleteMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
      db.users = db.users.filter((u) => !where.id.in.includes(u.id));
      return { count: 0 };
    }),
    create: vi.fn(async ({ data }: { data: Omit<UserRow, "id"> }) => {
      const row = { id: `u${nextId++}`, ...data };
      db.users.push(row);
      return { id: row.id, email: row.email };
    }),
    findUnique: vi.fn(async ({ where }: { where: { email: string } }) => db.users.find((u) => u.email === where.email) ?? null),
  },
  stressScenario: {
    deleteMany: vi.fn(async ({ where }: { where: { userId: { in: string[] } } }) => {
      db.scenarios = db.scenarios.filter((s) => !where.userId.in.includes(s.userId));
    }),
  },
  journalEntry: {
    findMany: vi.fn(async ({ where }: { where: { userId: { in: string[] } } }) =>
      db.entries.filter((e) => where.userId.in.includes(e.userId) && e.screenshot).map((e) => ({ screenshot: e.screenshot })),
    ),
  },
  watchlist: { create: vi.fn(async ({ data }: { data: unknown }) => void db.watchlists.push(data)) },
  alert: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => void db.alerts.push(...data)) },
  portfolio: {
    create: vi.fn(async (args: { data: { positions: { create: unknown[] } } }) => {
      const row = { id: `p${nextId++}`, data: args.data };
      db.portfolios.push(row);
      return { id: row.id };
    }),
  },
  trade: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => void db.trades.push(...data)) },
  lot: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => void db.lots.push(...data)) },
  dividend: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => void db.dividends.push(...data)) },
  cashFlow: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => void db.cashFlows.push(...data)) },
  portfolioSnapshot: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => void db.snapshots.push(...data)) },
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { count: (a: unknown) => tx.user.count(a as never) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => {
      const run = chain.then(() => fn(tx));
      chain = run.catch(() => undefined);
      return run;
    },
  },
}));
vi.mock("@/lib/auth-core", () => ({ hashPassword: vi.fn(async (p: string) => `hash:${p.length}`) }));
// Made-up closes for every calendar day up to 15 June 2031: no test reaches the price feed.
vi.mock("@/lib/services/yahooFinance", () => ({
  getQuote: vi.fn(async () => null),
  getHistoricalPrices: vi.fn(async (ticker: string) =>
    Array.from({ length: 120 }, (_, i) => ({ date: new Date(Date.UTC(2031, 5, 15) - i * 86_400_000).toISOString().slice(0, 10), close: ticker.endsWith("=X") ? 0.9 : 100 })),
  ),
}));

import { createOwner, needsSetup, openDemo, SetupDoneError } from "@/lib/setup";

beforeEach(() => {
  db.users = [];
  for (const k of ["watchlists", "alerts", "portfolios", "trades", "lots", "dividends", "cashFlows", "snapshots", "scenarios", "entries"] as const) db[k] = [];
  db.locks = 0;
  chain = Promise.resolve();
});

describe("needsSetup", () => {
  it("is true with no users and stays true when only the demo exists", async () => {
    expect(await needsSetup()).toBe(true);
    db.users.push({ id: "d", email: "demo@example.com", role: "DEMO" });
    expect(await needsSetup()).toBe(true);
  });
  it("is false once a real login exists", async () => {
    db.users.push({ id: "a", email: "me@example.com", role: "ADMIN" });
    expect(await needsSetup()).toBe(false);
  });
});

describe("openDemo", () => {
  it("creates one demo user with the invented account and takes the lock first", async () => {
    const user = await openDemo(new Date("2031-06-15T12:00:00Z"));
    expect(user.email).toBe("demo@example.com");
    expect(db.users).toHaveLength(1);
    expect(db.users[0].role).toBe("DEMO");
    expect(db.locks).toBe(1);
    expect(db.portfolios).toHaveLength(1);
    expect(db.portfolios[0].data.positions.create).toHaveLength(DEMO_POSITIONS.length);
    expect(db.trades).toHaveLength(DEMO_TRADES.length);
    expect(db.lots).toHaveLength(DEMO_LOTS.length);
    expect(db.dividends).toHaveLength(DEMO_DIVIDENDS.length);
    expect(db.cashFlows).toHaveLength(DEMO_CASH_FLOWS.length);
    expect(db.alerts).toHaveLength(DEMO_ALERTS.length);
    expect(db.watchlists).toHaveLength(1);
    expect((db.watchlists[0] as { name: string }).name).toBe(DEMO_WATCHLIST.name);
    // 89 days before today; today's own snapshot is taken by the app.
    expect(db.snapshots).toHaveLength(89);
    const shares = DEMO_POSITIONS.reduce((s, p) => s + p.shares, 0);
    expect((db.snapshots[0] as { totalValue: number }).totalValue).toBeCloseTo(shares * 100 * 0.9, 2);
  });

  it("dates trades relative to the given day", async () => {
    await openDemo(new Date("2031-06-15T12:00:00Z"));
    const first = db.trades[0] as { executedAt: Date };
    const t = DEMO_TRADES[0];
    const expected = new Date(Date.UTC(2031, 5, 15));
    expected.setUTCDate(expected.getUTCDate() - t.daysAgo);
    expect(first.executedAt.toISOString()).toBe(expected.toISOString());
  });

  it("opens an existing demo again without seeding twice", async () => {
    const a = await openDemo();
    const b = await openDemo();
    expect(b.id).toBe(a.id);
    expect(db.users).toHaveLength(1);
    expect(db.portfolios).toHaveLength(1);
  });

  it("refuses once an owner exists", async () => {
    db.users.push({ id: "a", email: "me@example.com", role: "ADMIN" });
    await expect(openDemo()).rejects.toBeInstanceOf(SetupDoneError);
    expect(db.portfolios).toHaveLength(0);
  });

  it("gives the demo euro totals, its cash flows are in euro", async () => {
    await openDemo();
    expect(db.users[0].baseCurrency).toBe("EUR");
  });

  it("closes the demo's password: it is a hash of random text, not a known value", async () => {
    await openDemo();
    expect(db.users[0].passwordHash).toMatch(/^hash:/);
  });
});

describe("createOwner", () => {
  it("creates an administrator with a trimmed, lower-case email and a hashed password", async () => {
    const user = await createOwner("  Me@Example.COM ", "a-long-enough-pw");
    expect(user.email).toBe("me@example.com");
    expect(db.users).toHaveLength(1);
    expect(db.users[0].role).toBe("ADMIN");
    expect(db.users[0].passwordHash).not.toContain("a-long-enough-pw");
    expect(db.portfolios).toHaveLength(0);
  });

  it("keeps euro totals unless another base currency is chosen", async () => {
    await createOwner("me@example.com", "a-long-enough-pw");
    expect(db.users[0].baseCurrency).toBe("EUR");
  });

  it("stores the base currency chosen at setup", async () => {
    await createOwner("me@example.com", "a-long-enough-pw", "USD");
    expect(db.users[0].baseCurrency).toBe("USD");
  });

  it("deletes the demo user when you start with your own account", async () => {
    await openDemo();
    expect(db.users.map((u) => u.role)).toEqual(["DEMO"]);
    await createOwner("me@example.com", "a-long-enough-pw");
    expect(db.users.map((u) => u.role)).toEqual(["ADMIN"]);
  });

  it("deletes the demo's stress scenarios and screenshot files with it, and nobody else's", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "journal-"));
    vi.stubEnv("JOURNAL_DIR", dir);
    try {
      for (const name of ["demo.png", "other.png"]) writeFileSync(path.join(dir, name), "x");
      const demo = await openDemo();
      db.scenarios.push({ userId: demo.id }, { userId: "someone" });
      db.entries.push({ userId: demo.id, screenshot: "demo.png" }, { userId: demo.id, screenshot: null }, { userId: "someone", screenshot: "other.png" });
      await createOwner("me@example.com", "a-long-enough-pw");
      expect(db.scenarios).toEqual([{ userId: "someone" }]);
      expect(readdirSync(dir)).toEqual(["other.png"]);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("answers a second setup with SetupDoneError", async () => {
    await createOwner("me@example.com", "a-long-enough-pw");
    await expect(createOwner("other@example.com", "another-long-pw")).rejects.toBeInstanceOf(SetupDoneError);
    expect(db.users).toHaveLength(1);
    expect(await needsSetup()).toBe(false);
  });

  it("lets only one of two simultaneous setups win", async () => {
    const results = await Promise.allSettled([
      createOwner("one@example.com", "a-long-enough-pw"),
      createOwner("two@example.com", "a-long-enough-pw"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(SetupDoneError);
    expect(db.users.filter((u) => u.role === "ADMIN")).toHaveLength(1);
  });
});
