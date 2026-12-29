import { prisma } from "@/lib/prisma";
import { asBaseCurrency } from "@/lib/currencies";
import { valueLive } from "@/lib/services/portfolioLive";
import { toPortfolioInput } from "@/lib/services/portfolioInput";

/**
 * The daily portfolio snapshot behind `POST /api/performance/snapshot` (cron secret or
 * session) and the dashboard's refresh-on-open. Moved out
 * of the route unchanged.
 *
 * Values are stored in the owner's base currency and follow the same rules as /api/portfolio/live:
 *  - manual book: value = recorded accountValue, cost = net deposits (a
 *    manual book without both is skipped — position notional is not value);
 *  - imported book: value/cost = live positions, converted to the base currency; positions
 *    without an FX rate are left out and listed in the response.
 */

/** The `portfolio_snapshots.date` a snapshot taken at `now` gets: the local calendar day, as UTC midnight.
 * The column is a plain date and Prisma stores the UTC day, so local midnight east of UTC landed one day early. */
export function snapshotDay(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export interface SnapshotResult {
  snapshotDate: string;
  portfolios: Array<{ portfolioId: string; totalValue: number; totalCost: number; currency: string }>;
  skipped: Array<{ portfolioId: string; reason: string }>;
  warnings: Awaited<ReturnType<typeof valueLive>>["warnings"];
}

/** Snapshot `userId`'s portfolios (null = every portfolio, the cron path). Null when there are none. */
export async function takeSnapshots(userId: string | null, now: Date = new Date()): Promise<SnapshotResult | null> {
  const portfolios = await prisma.portfolio.findMany({
    // Session path: only that user's portfolios. Cron path: all portfolios.
    where: userId ? { userId } : {},
    include: {
      positions: true,
      trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] },
      user: { select: { baseCurrency: true } },
    },
  });

  if (portfolios.length === 0) return null;

  const inputs = portfolios.map((p) => toPortfolioInput(p));

  // Each owner's books are valued in that owner's base currency (the cron path covers several owners).
  const baseOf = portfolios.map((p) => asBaseCurrency(p.user.baseCurrency));
  const valued: Awaited<ReturnType<typeof valueLive>>["portfolios"] = new Array(portfolios.length);
  const rates: Awaited<ReturnType<typeof valueLive>>["rate"][] = new Array(portfolios.length);
  const warnings: SnapshotResult["warnings"] = [];
  for (const base of new Set(baseOf)) {
    const at = portfolios.flatMap((_, i) => (baseOf[i] === base ? [i] : []));
    const part = await valueLive(
      at.map((i) => inputs[i]),
      base,
    );
    at.forEach((i, k) => {
      valued[i] = part.portfolios[k];
      rates[i] = part.rate;
    });
    warnings.push(...part.warnings);
  }

  const today = snapshotDay(now);

  const results: SnapshotResult["portfolios"] = [];
  const skipped: SnapshotResult["skipped"] = [];

  for (let i = 0; i < portfolios.length; i++) {
    const portfolio = portfolios[i];
    const v = valued[i];
    const rate = rates[i];
    const base = baseOf[i];

    let totalValue: number | null = null;
    let totalCost: number | null = null;
    if (v.isManual) {
      const acct = portfolio.accountCurrency || portfolio.baseCurrency || "EUR";
      const r = rate(acct, base);
      if (portfolio.accountValue == null || portfolio.netDeposits == null) {
        skipped.push({
          portfolioId: portfolio.id,
          reason: "manual portfolio needs both account value and net deposits",
        });
        continue;
      }
      if (r === null) {
        skipped.push({ portfolioId: portfolio.id, reason: `no FX rate for ${acct}` });
        continue;
      }
      totalValue = portfolio.accountValue * r;
      totalCost = portfolio.netDeposits * r;
    } else {
      if (portfolio.positions.length === 0) continue;
      // A day without one of the prices would read as a fall and a rise again: no snapshot rather than a short one.
      const without = v.positions.filter((pos) => pos.unpriced).map((pos) => pos.ticker);
      if (without.length) {
        skipped.push({ portfolioId: portfolio.id, reason: `no price for ${without.join(", ")}` });
        continue;
      }
      let value = 0;
      let cost = 0;
      let counted = 0;
      v.positions.forEach((pos) => {
        const rv = rate(pos.positionCurrency, base);
        const rc = rate(pos.costCurrency, base);
        if (rv === null || rc === null) return;
        value += pos.marketValue * rv;
        cost += pos.costBasis * rc;
        counted++;
      });
      if (counted === 0) {
        skipped.push({ portfolioId: portfolio.id, reason: `no position could be converted to ${base}` });
        continue;
      }
      // A live book is worth its positions PLUS its cash (portfolioValuation.ts, same rule as
      // /api/portfolio/live). Leaving the cash out made every snapshot lower than the NAV on the
      // dashboard, and the TWR read a deposit as a loss. Cash without an FX rate is left out.
      if (portfolio.cash) {
        const rCash = rate(portfolio.accountCurrency || portfolio.baseCurrency || base, base);
        if (rCash !== null) value += portfolio.cash * rCash;
      }
      totalValue = value;
      totalCost = cost;
    }

    // External flows booked today (deposits +, withdrawals −, base currency) — the TWR
    // strips them from the day's value change (F4: this used to be a constant 0).
    const flowRows = await prisma.cashFlow.findMany({
      where: { portfolioId: portfolio.id, date: today },
      select: { amount: true },
    });
    const cashFlow = flowRows.reduce((s, f) => s + f.amount, 0);

    // Upsert snapshot for today
    await prisma.portfolioSnapshot.upsert({
      where: {
        portfolioId_date: {
          portfolioId: portfolio.id,
          date: today,
        },
      },
      // `createdAt` is when the value was taken: a flow recorded later is not in it (returns.ts, withFlows).
      update: {
        totalValue,
        totalCost,
        cashFlow,
        createdAt: new Date(),
      },
      create: {
        portfolioId: portfolio.id,
        date: today,
        totalValue,
        totalCost,
        cashFlow,
      },
    });

    results.push({
      portfolioId: portfolio.id,
      totalValue: Math.round(totalValue * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      currency: base,
    });
  }

  return {
    snapshotDate: today.toISOString().split("T")[0],
    portfolios: results,
    skipped,
    warnings,
  };
}

/** Does `userId` already have a snapshot dated `day` on any portfolio? */
export async function hasSnapshotOn(userId: string, day: Date): Promise<boolean> {
  const row = await prisma.portfolioSnapshot.findFirst({
    where: { date: day, portfolio: { userId } },
    select: { id: true },
  });
  return row != null;
}
