import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  parseTrading212CSV,
  parseIBKRCSV,
  type ParsedImport,
} from "@/lib/services/portfolioImport";
import { resolveListings } from "@/lib/services/importListings";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { checkDeclaredSize } from "@/lib/uploadSize";
import { routeLogger as logger } from "@/lib/routeLogger";

const SUPPORTED_BASE = new Set(["EUR", "USD", "GBP"]);
const MAX_CSV_BYTES = 5 * 1024 * 1024;

async function createPortfolio(
  userId: string,
  name: string,
  broker: string,
  parsed: ParsedImport,
) {
  const { positions, trades } = parsed;
  const closedLots = parsed.closedLots ?? [];
  const baseCurrency =
    parsed.accountCurrency && SUPPORTED_BASE.has(parsed.accountCurrency)
      ? parsed.accountCurrency
      : await getBaseCurrency(userId);

  const portfolio = await prisma.portfolio.create({
    data: {
      userId,
      name,
      broker,
      importedAt: new Date(),
      baseCurrency,
      positions: {
        create: positions.map((p) => ({
          ticker: p.ticker,
          shares: p.shares,
          avgCost: p.avgCost,
          currency: p.currency,
        })),
      },
      trades: {
        create: trades.map((t) => ({
          ticker: t.ticker,
          side: t.side,
          shares: t.shares,
          price: t.price,
          fees: t.fees,
          currency: t.currency,
          executedAt: t.executedAt,
        })),
      },
      // The broker's own realized result per sale. No trade ids on purpose:
      // these are broker figures, so "Rebuild Lots" refuses to overwrite them.
      lots: {
        create: closedLots.map((l) => ({
          ticker: l.ticker,
          openDate: l.openDate,
          shares: l.shares,
          costBasis: l.costBasis,
          fees: 0,
          closeDate: l.closeDate,
          closePrice: l.closePrice,
          closeFees: l.closeFees,
          realizedGain: l.realizedGain,
          method: "AVG",
          status: "CLOSED",
          currency: l.currency,
        })),
      },
    },
    include: { positions: true, trades: true },
  });

  logger.info("Portfolio imported", {
    broker,
    positions: positions.length,
    trades: trades.length,
    closedLots: closedLots.length,
  });

  return apiSuccess(
    {
      portfolio,
      summary: {
        positionsImported: positions.length,
        tradesImported: trades.length,
        closedLotsImported: closedLots.length,
        warnings: parsed.warnings ?? [],
      },
    },
    201,
  );
}

const PARSERS: Record<
  string,
  { parse: (csv: string) => ParsedImport; label: string }
> = {
  trading212: { parse: parseTrading212CSV, label: "Trading212 export" },
  ibkr: { parse: parseIBKRCSV, label: "IBKR Activity Statement export" },
};

export async function POST(request: NextRequest) {
  try {
    const { userId } = await verifyAuth();
    // Declared size first — formData() buffers the whole body.
    const declared = checkDeclaredSize(request.headers.get("content-length"), MAX_CSV_BYTES, "File");
    if (!declared.ok) return apiError(declared.error, declared.status);
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const broker = (formData.get("broker") as string) || "trading212";
    const name = (formData.get("name") as string) || `${broker} Import`;

    if (!file) return apiError("No file provided", 400);
    if (file.size > MAX_CSV_BYTES)
      return apiError("File too large (max 5MB)", 400);

    const parser = PARSERS[broker];
    if (!parser) return apiError(`Broker "${broker}" not supported yet`, 400);

    const csv = await file.text();
    const read = parser.parse(csv);

    if (read.positions.length === 0 && read.trades.length === 0) {
      return apiError(
        `Could not parse CSV. Check the format matches ${parser.label}.`,
        400,
      );
    }

    const { parsed, unmatched } = await resolveListings(read);
    if (unmatched.length)
      parsed.warnings = [
        ...(parsed.warnings ?? []),
        `${unmatched.join(", ")}: no listing matches the ISIN, so these holdings have no price and stay out of the totals.`,
      ];

    return await createPortfolio(userId, name.slice(0, 100), broker, parsed);
  } catch (error) {
    logger.error("Portfolio import error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Import failed", 500);
  }
}
