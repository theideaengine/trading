import { prisma } from "../prisma";
import { asBaseCurrency, type BaseCurrency } from "../currencies";
import { getRate } from "./forex";

/** The currency this user's totals, snapshots and cash flows are in. */
export async function getBaseCurrency(userId: string): Promise<BaseCurrency> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { baseCurrency: true } });
  return asBaseCurrency(row?.baseCurrency);
}

export class RateUnavailableError extends Error {
  constructor(from: string, to: string) {
    super(`No exchange rate from ${from} to ${to} right now. Try again in a minute.`);
  }
}

export interface BaseCurrencyChange {
  from: BaseCurrency;
  to: BaseCurrency;
  /** Units of `to` per 1 `from`; 1 when nothing changed. */
  rate: number;
}

/**
 * Switch the currency of one user's totals. Stored history (daily snapshots and cash flows) and the
 * portfolio-value alerts are kept in the base currency, so they are multiplied by today's rate in the same transaction. One constant
 * rate over the whole history keeps every percentage (returns, drawdown) exactly as it was; only
 * the amounts change. The rate comes from the same free source as the live totals; without a rate
 * nothing changes.
 */
export async function changeBaseCurrency(userId: string, to: BaseCurrency): Promise<BaseCurrencyChange> {
  const from = await getBaseCurrency(userId);
  if (from === to) return { from, to, rate: 1 };
  const rate = await getRate(from, to);
  if (rate === null || !(rate > 0)) throw new RateUnavailableError(from, to);

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      UPDATE portfolio_snapshots s
      SET total_value = s.total_value * ${rate}::numeric,
          total_cost = s.total_cost * ${rate}::numeric,
          cash_flow = s.cash_flow * ${rate}::numeric
      FROM portfolios p
      WHERE s.portfolio_id = p.id AND p.user_id = ${userId}`;
    await tx.$executeRaw`
      UPDATE cash_flows c
      SET amount = c.amount * ${rate}::numeric
      FROM portfolios p
      WHERE c.portfolio_id = p.id AND p.user_id = ${userId}`;
    await tx.$executeRaw`
      UPDATE alerts
      SET threshold = threshold * ${rate}::double precision
      WHERE user_id = ${userId} AND condition IN ('PORTFOLIO_VALUE_ABOVE', 'PORTFOLIO_VALUE_BELOW')`;
    await tx.user.update({ where: { id: userId }, data: { baseCurrency: to } });
  });
  return { from, to, rate };
}
