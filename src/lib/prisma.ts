import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Money and quantities are exact decimals in the database (numeric columns). This is the ONE place
 * where they become JavaScript numbers: every row read through `prisma` already has numbers, so the
 * calculation code keeps working on numbers. Writes need nothing special: a number is accepted for a
 * decimal column and the database rounds it to the column's scale (cash 4 decimals, prices and
 * quantities 8). Sums that must stay exact are done in SQL; see `decimalToNumber` for converting them.
 */
type Dec = Prisma.Decimal;

/** A decimal read from the database (or a sum of them) as a number; null and undefined stay as they are. */
export function decimalToNumber(v: Dec | number | null): number | null;
export function decimalToNumber(v: Dec | number): number;
export function decimalToNumber(v: Dec | number | null | undefined): number | null | undefined {
  if (v === null || v === undefined) return v;
  return typeof v === "number" ? v : v.toNumber();
}

const req = <K extends string>(k: K) => ({
  needs: { [k]: true } as { [P in K]: true },
  compute: (row: { [P in K]: Dec }): number => row[k].toNumber(),
});
const opt = <K extends string>(k: K) => ({
  needs: { [k]: true } as { [P in K]: true },
  compute: (row: { [P in K]: Dec | null }): number | null => (row[k] === null ? null : row[k]!.toNumber()),
});

export const exactMoney = {
  name: "exact-money",
  result: {
    watchlistItem: { targetPrice: opt("targetPrice") },
    portfolio: {
      cash: opt("cash"),
      accountValue: opt("accountValue"),
      marginUsed: opt("marginUsed"),
      netDeposits: opt("netDeposits"),
      interestPaid: opt("interestPaid"),
    },
    position: {
      shares: req("shares"),
      avgCost: req("avgCost"),
      currentPrice: opt("currentPrice"),
      marketValue: opt("marketValue"),
      unrealizedPnl: opt("unrealizedPnl"),
    },
    trade: { shares: req("shares"), price: req("price"), fees: req("fees") },
    dividend: {
      shares: req("shares"),
      grossRate: req("grossRate"),
      grossAmount: req("grossAmount"),
      withholdingTax: req("withholdingTax"),
      netAmount: req("netAmount"),
    },
    lot: {
      shares: req("shares"),
      costBasis: req("costBasis"),
      fees: req("fees"),
      closePrice: opt("closePrice"),
      closeFees: opt("closeFees"),
      realizedGain: opt("realizedGain"),
    },
    portfolioSnapshot: { totalValue: req("totalValue"), totalCost: req("totalCost"), cashFlow: req("cashFlow") },
    journalEntry: { plannedStop: opt("plannedStop"), plannedTarget: opt("plannedTarget") },
    cashFlow: { amount: req("amount") },
  },
};

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
  max: parseInt(process.env.DB_POOL_MAX || "10", 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

function makeClient() {
  return new PrismaClient({ adapter }).$extends(exactMoney);
}

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof makeClient> | undefined;
};

export const prisma = globalForPrisma.prisma ?? makeClient();

/** The client inside `prisma.$transaction(async (tx) => …)`. */
export type Tx = Omit<typeof prisma, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export default prisma;
