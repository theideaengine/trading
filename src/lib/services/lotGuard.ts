import { prisma } from "../prisma";
import { isSyncedBroker, SYNCED_PORTFOLIO_MESSAGE } from "./syncedBrokers";

export { isSyncedBroker, SYNCED_BROKERS, SYNCED_PORTFOLIO_MESSAGE } from "./syncedBrokers";

/** A lot that no trade produced: entered by hand or imported from the broker's own Result column. Those carry the
 * broker's real net result, which a price × shares rebuild cannot reproduce
 * (CFD financing, FX fees). Rebuild-generated lots always carry a trade id —
 * orphan sells keep their closeTradeId — so "both ids null" is exact. */
export const HAND_ENTERED_LOT = { tradeId: null, closeTradeId: null } as const;

/** Only lots that a rebuild itself could have produced. */
export const TRADE_DERIVED_LOT = {
  OR: [{ tradeId: { not: null } }, { closeTradeId: { not: null } }],
};

export class RebuildRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RebuildRefused";
  }
}

export const MANUAL_PORTFOLIO_MESSAGE =
  "Rebuild refused: this is a manual portfolio. Its lots hold the broker's " +
  "own results and are never recomputed from trades.";

export function handEnteredMessage(count: number): string {
  return (
    `Rebuild refused: ${count} lot(s) in this portfolio were entered by hand or ` +
    `imported from the broker's result (no source trade). A rebuild recomputes ` +
    `lots from trade price × shares and would replace the broker's figures. ` +
    `Edit those lots directly instead.`
  );
}

/** Why a "Rebuild Lots" must not run for this portfolio, or null when it may. */
export async function rebuildGuard(
  portfolioId: string,
  broker: string,
): Promise<string | null> {
  if (broker === "manual") return MANUAL_PORTFOLIO_MESSAGE;
  if (isSyncedBroker(broker)) return SYNCED_PORTFOLIO_MESSAGE;
  const handEntered = await prisma.lot.count({
    where: { portfolioId, ...HAND_ENTERED_LOT },
  });
  return handEntered > 0 ? handEnteredMessage(handEntered) : null;
}
