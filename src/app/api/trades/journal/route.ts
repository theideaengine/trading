import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { loadJournal } from "@/lib/services/journalData";
import { routeLogger as logger } from "@/lib/routeLogger";

/* GET /api/trades/journal — round-trip trades + expectancy stats, rebuilt from
 * the user's raw executions via FIFO lot matching, joined to the journal
 * entries (planned stop/target, tags, notes) → R-multiple, R-expectancy and
 * MAE/MFE from daily bars. Research only. */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const j = await loadJournal(userId);
    return apiSuccess({
      closedTrades: j.closedTrades,
      openLots: j.openLots,
      unmatched: j.unmatched,
      stats: j.stats,
      tags: j.tags,
      priceData: j.priceData,
    });
  } catch (err) {
    logger.error("Trade journal failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to build trade journal", 500);
  }
}
