import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const params = request.nextUrl.searchParams;

    const page = Math.max(1, parseInt(params.get("page") || "1"));
    const limit = Math.min(
      100,
      Math.max(1, parseInt(params.get("limit") || "25")),
    );
    const ticker = params.get("ticker")?.toUpperCase();
    const side = params.get("side")?.toUpperCase();
    const from = params.get("from");
    const to = params.get("to");

    const where: Record<string, unknown> = {
      portfolio: { userId },
    };

    if (ticker) where.ticker = { contains: ticker };
    if (side && (side === "BUY" || side === "SELL")) {
      where.side = { in: [side, side.toLowerCase()] };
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
      where.executedAt = dateFilter;
    }

    const [trades, total] = await Promise.all([
      prisma.trade.findMany({
        where,
        include: {
          portfolio: { select: { name: true, broker: true } },
        },
        orderBy: { executedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.trade.count({ where }),
    ]);

    return apiSuccess({
      trades,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch {
    return apiError("Failed to fetch trades", 500);
  }
}
