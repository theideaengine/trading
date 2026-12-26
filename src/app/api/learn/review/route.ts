import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { aiChatRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getHistoricalPrices } from "@/lib/services/yahooFinance";
import { AiOffError, generateText } from "@/lib/services/aiAnalyst";
import { getCached, setCache } from "@/lib/services/cache";
import { sma, ema, rsi } from "@/lib/services/analytics/indicators";
import { routeLogger as logger } from "@/lib/routeLogger";
import { excursions } from "@/lib/services/journalMetrics";

/* POST /api/learn/review — AI coach review of ONE closed round-trip from the
 * journal. The route computes the objective chart context itself (trend, RSI,
 * 20-EMA distance at entry; MFE/MAE over the hold) so the model coaches on
 * PROCESS from real numbers instead of inventing them. Reviews the past only —
 * research/education, never advice on a live position. */

const tradeSchema = z.object({
  ticker: z
    .string()
    .regex(/^[A-Za-z0-9.\-]{1,12}$/)
    .transform((t) => t.toUpperCase()),
  direction: z.enum(["long", "short"]),
  shares: z.number().positive(),
  entryPrice: z.number().positive(),
  exitPrice: z.number().positive(),
  entryDate: z.string().datetime(),
  exitDate: z.string().datetime(),
  holdingDays: z.number().int().min(0),
  pnl: z.number(),
  returnPct: z.number(),
});

const SYSTEM =
  "You are a calm trading coach reviewing a CLOSED trade with a retail " +
  "momentum trader. Coach the PROCESS, not the outcome — a profitable trade " +
  "can be badly executed and a loser well executed. Use ONLY the numbers " +
  "provided; do not invent data. Structure your reply as exactly three short " +
  "paragraphs: (1) what the chart context said at entry and whether the entry " +
  "fit a momentum playbook, (2) the strongest and weakest part of the " +
  "execution (use the MFE/MAE and capture ratio), (3) ONE specific drill or " +
  "habit for the next trade. Max 170 words total. Plain prose, no headings, " +
  "no bullet lists. Never recommend buying or selling anything now.";

function lastAt(series: (number | null)[], idx: number): number | null {
  for (let i = idx; i >= 0; i--) if (series[i] != null) return series[i];
  return null;
}

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await aiChatRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  let trade: z.infer<typeof tradeSchema>;
  try {
    trade = tradeSchema.parse(await request.json());
  } catch {
    return apiError("Invalid trade payload", 400);
  }

  const cacheKey = `learn:review:${trade.ticker}:${trade.entryDate.slice(0, 10)}:${trade.exitDate.slice(0, 10)}:${trade.entryPrice}:${trade.exitPrice}`;
  const cached = await getCached<{ review: string }>(cacheKey);
  if (cached) return apiSuccess(cached);

  try {
    // Pick a history window long enough to include the entry plus ~200 bars of
    // look-back for the trend indicators.
    const entryTs = new Date(trade.entryDate).getTime();
    const ageMonths = (Date.now() - entryTs) / (30 * 24 * 3600 * 1000);
    const period = ageMonths < 2 ? "1y" : ageMonths < 13 ? "2y" : "5y";
    const bars = await getHistoricalPrices(trade.ticker, period);
    if (!bars || bars.length < 30) {
      return apiError("Not enough price history to review this trade", 422);
    }

    const entryDay = trade.entryDate.slice(0, 10);
    const exitDay = trade.exitDate.slice(0, 10);
    let entryIdx = bars.findIndex((b) => b.date >= entryDay);
    if (entryIdx === -1) entryIdx = bars.length - 1;
    let exitIdx = bars.findIndex((b) => b.date >= exitDay);
    if (exitIdx === -1) exitIdx = bars.length - 1;
    if (exitIdx < entryIdx) exitIdx = entryIdx;

    const closes = bars.map((b) => b.close);
    const sma50 = lastAt(sma(closes, 50), entryIdx);
    const sma200 = lastAt(sma(closes, 200), entryIdx);
    const ema20 = lastAt(ema(closes, 20), entryIdx);
    const rsi14 = lastAt(rsi(closes, 14), entryIdx);
    const entryClose = closes[entryIdx];

    // Excursions over the hold, measured from the actual fill price (shared with the journal).
    const exc = excursions(bars, trade.entryPrice, trade.direction, {
      entryDay: bars[entryIdx].date,
      exitDay: bars[exitIdx].date,
      exit: trade.exitPrice,
    });
    const mfePct = exc?.mfePct ?? null;
    const maePct = exc?.maePct ?? null;
    const captured = exc?.capturePct ?? null;

    const fmt = (n: number | null, digits = 2) =>
      n == null ? "n/a" : n.toFixed(digits);

    const prompt = `Closed ${trade.direction} trade in ${trade.ticker}:
- Entry ${trade.entryPrice.toFixed(2)} on ${entryDay}, exit ${trade.exitPrice.toFixed(2)} on ${exitDay} (${trade.holdingDays} day hold, ${trade.shares} shares).
- Result: ${trade.returnPct >= 0 ? "+" : ""}${trade.returnPct.toFixed(2)}% (${trade.pnl >= 0 ? "+" : ""}${trade.pnl.toFixed(0)} P&L).
- Chart context AT ENTRY (daily): close ${fmt(entryClose)}, 20-EMA ${fmt(ema20)}, 50-DMA ${fmt(sma50)}, 200-DMA ${fmt(sma200)}, RSI(14) ${fmt(rsi14, 0)}.
- During the hold: max favorable excursion ${fmt(mfePct)}% / max adverse excursion ${fmt(maePct)}% from entry.
- Capture ratio: ${captured == null ? "n/a (no favorable move)" : `${captured.toFixed(0)}% of the best available move was kept`}.

Review this trade now.`;

    const review = await generateText(prompt, SYSTEM);

    const payload = { review: review.trim() };
    await setCache(cacheKey, payload, 7 * 24 * 3600);
    return apiSuccess(payload);
  } catch (err) {
    if (err instanceof AiOffError) return apiError(err.message, 503);
    logger.error("Trade review failed", {
      ticker: trade.ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError(
      "Coach review unavailable — the AI backend isn't reachable right now.",
      503,
    );
  }
}
