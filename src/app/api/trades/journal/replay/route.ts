import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { loadJournal } from "@/lib/services/journalData";
import { replay, riskUnit, ruleLabel, RULE_PATTERN } from "@/lib/services/tradeReplay";
import { routeLogger as logger } from "@/lib/routeLogger";

/* GET /api/trades/journal/replay?rules=r1,r2,trail2,hold5 — historical replay of
 * each closed round-trip under alternative exit rules, in R. Process review of
 * past trades only; daily bars, cash prices (see tradeReplay.ts for the limits). */

const DEFAULT_RULES = "r1,r2,trail2,hold5";

const querySchema = z
  .string()
  .max(80)
  .transform((s) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))])
  .pipe(z.array(z.string().regex(RULE_PATTERN, "Unknown rule")).min(1).max(6));

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const parsed = querySchema.safeParse(request.nextUrl.searchParams.get("rules") ?? DEFAULT_RULES);
  if (!parsed.success) return apiError("rules: comma list of r1-r5, trail1-trail4(.5), hold1-hold99", 400);
  const rules = parsed.data;

  try {
    const j = await loadJournal(userId);
    const rows = j.closedTrades.map((t) => {
      const bars = j.bars.get(t.priceSymbol) ?? [];
      const input = {
        bars,
        entryDay: t.entryDate.slice(0, 10),
        entryPrice: t.entryPrice,
        direction: t.direction,
        plannedStop: t.entry?.plannedStop ?? null,
      };
      const unit = riskUnit(input);
      const actualR = unit
        ? (t.direction === "long" ? t.exitPrice - t.entryPrice : t.entryPrice - t.exitPrice) / unit.risk
        : null;
      return {
        ticker: t.ticker,
        portfolioName: t.portfolioName,
        direction: t.direction,
        entryDate: t.entryDate,
        exitDate: t.exitDate,
        riskFrom: unit?.from ?? null,
        actualR,
        results: rules.map((code) => replay(input, code)),
      };
    });
    const summary = rules.map((code, i) => {
      const rs = rows.map((r) => r.results[i].r).filter((x): x is number => x != null);
      const paired = rows.filter((r) => r.results[i].r != null && r.actualR != null);
      return {
        rule: code,
        label: ruleLabel(code),
        count: rs.length,
        avgR: rs.length ? rs.reduce((s, x) => s + x, 0) / rs.length : null,
        actualAvgR: paired.length ? paired.reduce((s, r) => s + (r.actualR as number), 0) / paired.length : null,
        gapFills: rows.filter((r) => r.results[i].gapFill).length,
      };
    });
    return apiSuccess({ rules: rules.map((code) => ({ code, label: ruleLabel(code) })), rows, summary, priceData: j.priceData });
  } catch (err) {
    logger.error("Journal replay failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to replay the journal", 500);
  }
}
