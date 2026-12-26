import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { aiChatRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { buildMarketOverview } from "@/lib/services/marketOverview";
import { analyzeWithOllama } from "@/lib/services/aiAnalyst";
import { getCached, setCache } from "@/lib/services/cache";
import { apiSuccess, apiError } from "@/lib/api-response";
import { routeLogger as logger } from "@/lib/routeLogger";

/* Daily AI market brief — turns the top-down overview (regime + breadth +
 * sector rotation) into a concise narrative via the configured LLM provider
 * (your own Ollama server; off by default). Cached so the backend is hit at most once per ~15
 * min. Research/education only. */

const SYSTEM =
  "You are a markets-desk strategist writing a concise top-down brief for an " +
  "experienced trader. Use ONLY the data provided — do not invent numbers. " +
  "Cover, in flowing prose: (1) the regime in one line, (2) where money is " +
  "rotating (leading vs lagging sectors), (3) what today's breadth implies, " +
  "(4) one or two things to watch. Max 150 words, no headings, no bullet " +
  "lists. This is research/education, never advice to buy or sell.";

const fmtSector = (s: { name: string; mom1m: number }) =>
  `${s.name} ${s.mom1m >= 0 ? "+" : ""}${s.mom1m.toFixed(1)}%`;

export async function GET(request: NextRequest) {
  // Auth is enforced by middleware too, but match the sibling AI endpoints:
  // explicit in-route auth + per-user rate limit (a local model is slow).
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await aiChatRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  try {
    const ov = await buildMarketOverview();
    const day = ov.asOf.slice(0, 10);
    const cacheKey = `market:brief:${day}`;

    const cached = await getCached<{
      brief: string;
      asOf: string;
      model: string;
    }>(cacheKey);
    if (cached) return apiSuccess(cached);

    const r = ov.regime;
    const b = ov.breadth;
    const top = ov.sectors.slice(0, 3).map(fmtSector).join(", ");
    const bottom = ov.sectors.slice(-3).map(fmtSector).join(", ");

    const prompt = `Market data as of ${day}:
- S&P 500 (SPY): $${r.spyPrice.toFixed(2)}, ${r.spyChangePct >= 0 ? "+" : ""}${r.spyChangePct.toFixed(2)}% today. Trend: ${r.trend} (${r.aboveSma50 ? "above" : "below"} 50-DMA, ${r.aboveSma200 ? "above" : "below"} 200-DMA). VIX ${r.vix?.toFixed(1) ?? "n/a"} (${r.vixLabel ?? "n/a"}).
- Breadth: ${b.advancers} advancers vs ${b.decliners} decliners of ${b.total} names (${b.pctGreen.toFixed(0)}% green).
- Strongest sectors (1-month momentum): ${top}.
- Weakest sectors (1-month momentum): ${bottom}.

Write the brief now.`;

    const result = await analyzeWithOllama({
      message: prompt,
      system: SYSTEM,
    });
    if (result.error) {
      // AI switched off is a setting, not a failure: answer 200 so the browser logs no error.
      return apiError(result.content, result.model === "off" ? 200 : 503, result.model === "off" ? { configured: false } : undefined);
    }

    const payload = { brief: result.content.trim(), asOf: ov.asOf, model: result.model };
    await setCache(cacheKey, payload, 15 * 60);
    return apiSuccess(payload);
  } catch (err) {
    logger.error("Market brief failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("AI brief unavailable — the AI backend is not reachable.", 503);
  }
}
