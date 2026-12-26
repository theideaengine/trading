import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { routeLogger as logger } from "@/lib/routeLogger";
import {
  HAND_ENTERED_LOT,
  TRADE_DERIVED_LOT,
  RebuildRefused,
  handEnteredMessage,
  rebuildGuard,
} from "@/lib/services/lotGuard";

/** Share-count tolerance for lot matching (fractional shares carry float residue). */
const LOT_EPS = 1e-9;

const rebuildSchema = z.object({
  portfolioId: z.string().min(1).max(64),
  method: z.enum(["FIFO", "LIFO"]).default("FIFO"),
});

// GET /api/lots — List lots with filters
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const params = request.nextUrl.searchParams;

    // parseInt("abc") is NaN, and Math.max(1, NaN) stays NaN -> a 500 from Prisma.
    const intParam = (v: string | null, fallback: number) => {
      const n = parseInt(v ?? "", 10);
      return Number.isFinite(n) ? n : fallback;
    };
    const page = Math.max(1, intParam(params.get("page"), 1));
    const limit = Math.min(100, Math.max(1, intParam(params.get("limit"), 50)));
    const portfolioId = params.get("portfolioId");
    const ticker = params.get("ticker")?.toUpperCase();
    const status = params.get("status")?.toUpperCase();
    const method = params.get("method")?.toUpperCase();
    const from = params.get("from");
    const to = params.get("to");

    const where: Record<string, unknown> = {
      portfolio: { userId },
    };

    if (portfolioId) where.portfolioId = portfolioId;
    if (ticker) where.ticker = { contains: ticker };
    if (status && (status === "OPEN" || status === "CLOSED")) {
      where.status = status;
    }
    if (method && (method === "FIFO" || method === "LIFO")) {
      where.method = method;
    }

    if (from || to) {
      const dateFilter: Record<string, Date> = {};
      if (from) {
        const d = new Date(from);
        if (isNaN(d.getTime())) return apiError("Invalid from date", 400);
        dateFilter.gte = d;
      }
      if (to) {
        const d = new Date(to + "T23:59:59.999Z");
        if (isNaN(d.getTime())) return apiError("Invalid to date", 400);
        dateFilter.lte = d;
      }
      where.openDate = dateFilter;
    }

    const [lots, total] = await Promise.all([
      prisma.lot.findMany({
        where,
        include: {
          portfolio: { select: { name: true, broker: true } },
        },
        orderBy: { openDate: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.lot.count({ where }),
    ]);

    // Summary for all matching lots (not just the current page). Money is
    // totalled per currency — EUR and USD lots are never added together.
    const allLots = await prisma.lot.findMany({
      where,
      select: {
        status: true,
        shares: true,
        costBasis: true,
        realizedGain: true,
        currency: true,
      },
    });

    const byCurrency = new Map<
      string,
      { currency: string; costBasis: number; realizedGain: number }
    >();
    let openCount = 0;
    let closedCount = 0;
    for (const l of allLots) {
      const ccy = l.currency || "EUR";
      const row = byCurrency.get(ccy) ?? {
        currency: ccy,
        costBasis: 0,
        realizedGain: 0,
      };
      if (l.status === "OPEN") {
        openCount++;
        row.costBasis += l.costBasis * l.shares;
      } else if (l.status === "CLOSED") {
        closedCount++;
        row.realizedGain += l.realizedGain ?? 0;
      }
      byCurrency.set(ccy, row);
    }

    const summary = {
      byCurrency: [...byCurrency.values()].sort((a, b) =>
        a.currency.localeCompare(b.currency),
      ),
      openCount,
      closedCount,
    };

    return apiSuccess({
      lots,
      summary,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch {
    return apiError("Failed to fetch lots", 500);
  }
}

// POST /api/lots — Rebuild lots from trades
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const parsed = rebuildSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return apiError("portfolioId is required; method must be FIFO or LIFO", 400);
    }
    const { portfolioId, method } = parsed.data;

    // Verify portfolio belongs to user
    const portfolio = await prisma.portfolio.findFirst({
      where: { id: portfolioId, userId },
    });
    if (!portfolio) {
      return apiError("Portfolio not found", 404);
    }

    const guard = await rebuildGuard(portfolioId, portfolio.broker);
    if (guard) return apiError(guard, 409);

    // Get all trades sorted by execution date
    const trades = await prisma.trade.findMany({
      where: { portfolioId },
      orderBy: { executedAt: "asc" },
    });

    if (trades.length === 0) {
      return apiError("No trades found for this portfolio", 400);
    }

    // Track open lots per ticker as we process trades
    // Each lot: { shares, costBasis (per share), fees, openDate, tradeId }
    interface OpenLot {
      shares: number;
      costBasis: number;
      fees: number;
      openDate: Date;
      tradeId: string;
      currency: string;
    }
    const openLots = new Map<string, OpenLot[]>();
    const lotsToCreate: Array<{
      portfolioId: string;
      ticker: string;
      openDate: Date;
      shares: number;
      costBasis: number;
      fees: number;
      closeDate: Date | null;
      closePrice: number | null;
      closeFees: number | null;
      realizedGain: number | null;
      method: string;
      status: string;
      currency: string;
      tradeId: string | null;
      closeTradeId: string | null;
    }> = [];

    let totalBuys = 0;
    let totalSells = 0;
    let totalRealizedGain = 0;
    // Sells with no earlier buy in the stored trades (truncated history, or a short sale).
    const orphanSells: string[] = [];

    for (const trade of trades) {
      const side = trade.side.toUpperCase();
      const ticker = trade.ticker;

      if (side === "BUY") {
        totalBuys++;
        const tickerLots = openLots.get(ticker) || [];
        tickerLots.push({
          shares: trade.shares,
          costBasis: trade.price,
          fees: trade.fees,
          openDate: trade.executedAt,
          tradeId: trade.id,
          currency: trade.currency,
        });
        openLots.set(ticker, tickerLots);
      } else if (side === "SELL") {
        totalSells++;
        let remainingSharesToSell = trade.shares;
        const tickerLots = openLots.get(ticker) || [];

        // FIFO: sell from oldest (index 0 first)
        // LIFO: sell from newest (last index first)
        const getNextLotIndex = () => {
          if (tickerLots.length === 0) return -1;
          return method === "FIFO" ? 0 : tickerLots.length - 1;
        };

        while (remainingSharesToSell > LOT_EPS && tickerLots.length > 0) {
          const lotIdx = getNextLotIndex();
          if (lotIdx === -1) break;
          const lot = tickerLots[lotIdx];

          // Fractional shares (T212): 15.5 − 8.7374 is 6.7626000000000005, so an exact
          // `<=` left a 1e-15 "open lot" behind. Within LOT_EPS counts as the whole lot.
          if (lot.shares <= remainingSharesToSell + LOT_EPS) {
            // Close entire lot
            const proportionalFees = trade.fees * (lot.shares / trade.shares);
            const realizedGain =
              (trade.price - lot.costBasis) * lot.shares -
              lot.fees -
              proportionalFees;
            totalRealizedGain += realizedGain;

            lotsToCreate.push({
              portfolioId,
              ticker,
              openDate: lot.openDate,
              shares: lot.shares,
              costBasis: lot.costBasis,
              fees: lot.fees,
              closeDate: trade.executedAt,
              closePrice: trade.price,
              closeFees: proportionalFees,
              realizedGain,
              method,
              status: "CLOSED",
              currency: lot.currency,
              tradeId: lot.tradeId,
              closeTradeId: trade.id,
            });

            remainingSharesToSell = Math.max(0, remainingSharesToSell - lot.shares);
            tickerLots.splice(lotIdx, 1);
          } else {
            // Partial close: split the lot
            const proportionalFees =
              trade.fees * (remainingSharesToSell / trade.shares);
            const proportionalOpenFees =
              lot.fees * (remainingSharesToSell / lot.shares);
            const realizedGain =
              (trade.price - lot.costBasis) * remainingSharesToSell -
              proportionalOpenFees -
              proportionalFees;
            totalRealizedGain += realizedGain;

            lotsToCreate.push({
              portfolioId,
              ticker,
              openDate: lot.openDate,
              shares: remainingSharesToSell,
              costBasis: lot.costBasis,
              fees: proportionalOpenFees,
              closeDate: trade.executedAt,
              closePrice: trade.price,
              closeFees: proportionalFees,
              realizedGain,
              method,
              status: "CLOSED",
              currency: lot.currency,
              tradeId: lot.tradeId,
              closeTradeId: trade.id,
            });

            // Reduce original lot
            lot.fees -= proportionalOpenFees;
            lot.shares -= remainingSharesToSell;
            remainingSharesToSell = 0;
          }
        }

        // If we still have shares to sell and no open lots, these are
        // short sells or orphaned sells — create a closed lot with
        // zero cost basis for tracking
        if (remainingSharesToSell > LOT_EPS) {
          orphanSells.push(`${ticker} ${trade.executedAt.toISOString().slice(0, 10)}`);
          const proportionalFees =
            trade.fees * (remainingSharesToSell / trade.shares);
          const realizedGain =
            trade.price * remainingSharesToSell - proportionalFees;
          totalRealizedGain += realizedGain;

          lotsToCreate.push({
            portfolioId,
            ticker,
            openDate: trade.executedAt,
            shares: remainingSharesToSell,
            costBasis: 0,
            fees: 0,
            closeDate: trade.executedAt,
            closePrice: trade.price,
            closeFees: proportionalFees,
            realizedGain,
            method,
            status: "CLOSED",
            currency: trade.currency,
            tradeId: null,
            closeTradeId: trade.id,
          });
        }

        openLots.set(ticker, tickerLots);
      }
    }

    // Create OPEN lots for remaining positions
    for (const [ticker, tickerLots] of openLots.entries()) {
      for (const lot of tickerLots) {
        lotsToCreate.push({
          portfolioId,
          ticker,
          openDate: lot.openDate,
          shares: lot.shares,
          costBasis: lot.costBasis,
          fees: lot.fees,
          closeDate: null,
          closePrice: null,
          closeFees: null,
          realizedGain: null,
          method,
          status: "OPEN",
          currency: lot.currency,
          tradeId: lot.tradeId,
          closeTradeId: null,
        });
      }
    }

    // Replace the trade-derived lots atomically: a failed insert must not leave
    // the portfolio with its lots deleted. The delete is also scoped to lots
    // that came from trades, and the guard is re-checked inside the
    // transaction, so a hand-entered lot can never be removed by a rebuild.
    let created = 0;
    try {
      created = await prisma.$transaction(async (tx) => {
        const handEntered = await tx.lot.count({
          where: { portfolioId, ...HAND_ENTERED_LOT },
        });
        if (handEntered > 0)
          throw new RebuildRefused(handEnteredMessage(handEntered));
        await tx.lot.deleteMany({
          where: { portfolioId, ...TRADE_DERIVED_LOT },
        });
        if (lotsToCreate.length === 0) return 0;
        const result = await tx.lot.createMany({ data: lotsToCreate });
        return result.count;
      });
    } catch (error) {
      if (error instanceof RebuildRefused) return apiError(error.message, 409);
      throw error;
    }

    const openCount = lotsToCreate.filter((l) => l.status === "OPEN").length;
    const closedCount = lotsToCreate.filter(
      (l) => l.status === "CLOSED",
    ).length;

    return apiSuccess({
      message: `Rebuilt ${created} lots using ${method}`,
      method,
      tradesProcessed: trades.length,
      totalBuys,
      totalSells,
      lotsCreated: created,
      openLots: openCount,
      closedLots: closedCount,
      totalRealizedGain,
      orphanSells: orphanSells.length,
      warnings:
        orphanSells.length > 0
          ? [
              `${orphanSells.length} sell(s) have no earlier buy in the stored trades (${orphanSells.slice(0, 5).join(", ")}${orphanSells.length > 5 ? ", …" : ""}). Each was booked as a closed lot at zero cost, so its full proceeds count as gain — check the trade history is complete before using these lots for tax.`,
            ]
          : [],
    });
  } catch (error) {
    logger.error("Lot rebuild failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to rebuild lots", 500);
  }
}
