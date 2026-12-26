import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { hashPassword } from "./auth-core";
import { DEFAULT_BASE_CURRENCY, type BaseCurrency } from "./currencies";
import { journalDir } from "./journalDir";
import { prisma, type Tx } from "./prisma";
import {
  DEMO_ALERTS,
  DEMO_BASE_CURRENCY,
  DEMO_CASH_FLOWS,
  DEMO_CURRENCY,
  DEMO_DIVIDENDS,
  DEMO_LOTS,
  DEMO_POSITIONS,
  DEMO_TRADES,
  DEMO_WATCHLIST,
  demoSnapshots,
} from "./demo-data";

const DEMO_EMAIL = "demo@example.com";

/** First start = nobody has created a login yet. The demo user does not count. */
export async function needsSetup(): Promise<boolean> {
  return (await prisma.user.count({ where: { role: { not: "DEMO" } } })) === 0;
}

export class SetupDoneError extends Error {}

/** One setup at a time, and none after the first login exists: two clicks must not create two logins. */
async function guarded<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(710002)`;
      if ((await tx.user.count({ where: { role: { not: "DEMO" } } })) > 0) throw new SetupDoneError();
      return work(tx);
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

export interface SetupUser {
  id: string;
  email: string;
}

/** Your login (an administrator) with empty books; totals are in `baseCurrency`. The demo, if there was one, is deleted. */
export async function createOwner(
  email: string,
  password: string,
  baseCurrency: BaseCurrency = DEFAULT_BASE_CURRENCY,
): Promise<SetupUser> {
  const passwordHash = await hashPassword(password);
  let screenshots: string[] = [];
  const owner = await guarded(async (tx) => {
    // The database deletes what belongs to the demo user, except the stress scenarios (no foreign
    // key) and the screenshot files.
    const demo = (await tx.user.findMany({ where: { role: "DEMO" }, select: { id: true } })).map((u) => u.id);
    if (demo.length) {
      const entries = await tx.journalEntry.findMany({
        where: { userId: { in: demo }, screenshot: { not: null } },
        select: { screenshot: true },
      });
      screenshots = entries.flatMap((e) => (e.screenshot ? [e.screenshot] : []));
      await tx.stressScenario.deleteMany({ where: { userId: { in: demo } } });
      await tx.user.deleteMany({ where: { id: { in: demo } } });
    }
    return tx.user.create({
      data: { email: email.trim().toLowerCase(), passwordHash, name: "Owner", role: "ADMIN", baseCurrency },
      select: { id: true, email: true },
    });
  });
  // After the commit: a file that cannot be deleted must not undo the setup.
  await Promise.all(screenshots.map((name) => fs.rm(path.join(journalDir(), path.basename(name)), { force: true }).catch(() => {})));
  return owner;
}

const day = (daysAgo: number, today: Date): Date => {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d;
};

/**
 * The demo user with its data; an existing one is opened again. Nobody can sign in to it with a
 * password: the password is random and not kept, so the session made here is the only way in.
 */
export async function openDemo(today: Date = new Date()): Promise<SetupUser> {
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  return guarded(async (tx) => {
    const there = await tx.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true, email: true, role: true } });
    if (there?.role === "DEMO") return { id: there.id, email: there.email };

    const user = await tx.user.create({
      data: { email: DEMO_EMAIL, passwordHash, name: "Demo", role: "DEMO", baseCurrency: DEMO_BASE_CURRENCY },
      select: { id: true, email: true },
    });

    await tx.watchlist.create({
      data: { userId: user.id, name: DEMO_WATCHLIST.name, items: { create: DEMO_WATCHLIST.items } },
    });
    await tx.alert.createMany({
      data: DEMO_ALERTS.map((a) => ({ userId: user.id, ...a, notifyTelegram: false, notifyInApp: true })),
    });

    const portfolio = await tx.portfolio.create({
      data: {
        userId: user.id,
        name: "Demo brokerage account",
        broker: "demo",
        source: "DEMO",
        baseCurrency: DEMO_BASE_CURRENCY,
        positions: {
          create: DEMO_POSITIONS.map((p) => ({
            ticker: p.ticker,
            shares: p.shares,
            avgCost: p.avgCost,
            currency: DEMO_CURRENCY,
            sector: p.sector,
          })),
        },
      },
      select: { id: true },
    });
    const portfolioId = portfolio.id;

    await tx.trade.createMany({
      data: DEMO_TRADES.map((t) => ({
        portfolioId,
        ticker: t.ticker,
        side: t.side,
        shares: t.shares,
        price: t.price,
        fees: t.fees,
        currency: DEMO_CURRENCY,
        executedAt: day(t.daysAgo, today),
      })),
    });
    await tx.lot.createMany({
      data: DEMO_LOTS.map((l) => {
        const closed = l.closeDaysAgo !== undefined && l.closePrice !== undefined;
        return {
          portfolioId,
          ticker: l.ticker,
          openDate: day(l.openDaysAgo, today),
          shares: l.shares,
          costBasis: l.costBasis,
          fees: 1,
          method: "FIFO",
          status: closed ? "CLOSED" : "OPEN",
          currency: DEMO_CURRENCY,
          ...(closed
            ? {
                closeDate: day(l.closeDaysAgo!, today),
                closePrice: l.closePrice,
                closeFees: 1,
                realizedGain: Math.round((l.shares * (l.closePrice! - l.costBasis) - 2) * 100) / 100,
              }
            : {}),
        };
      }),
    });
    await tx.dividend.createMany({
      data: DEMO_DIVIDENDS.map((d) => {
        const gross = Math.round(d.shares * d.grossRate * 100) / 100;
        const wht = Math.round(gross * 0.15 * 100) / 100;
        return {
          portfolioId,
          ticker: d.ticker,
          exDate: day(d.exDaysAgo, today),
          payDate: day(d.exDaysAgo - 14, today),
          shares: d.shares,
          grossRate: d.grossRate,
          grossAmount: gross,
          withholdingTax: wht,
          netAmount: Math.round((gross - wht) * 100) / 100,
          currency: DEMO_CURRENCY,
        };
      }),
    });
    await tx.cashFlow.createMany({
      data: DEMO_CASH_FLOWS.map((c) => ({
        portfolioId,
        date: day(c.daysAgo, today),
        amount: c.amount,
        source: "manual",
        note: c.note,
      })),
    });
    await tx.portfolioSnapshot.createMany({
      data: demoSnapshots().map((s) => ({
        portfolioId,
        date: day(s.daysAgo, today),
        totalValue: s.totalValue,
        totalCost: s.totalCost,
        cashFlow: 0,
      })),
    });
    return user;
  });
}
