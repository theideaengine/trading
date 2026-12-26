// Pure (no Prisma) so the browser-side lots page can use it too.
/** Books fed by the read-only broker sync (T212 orders + IBKR executions land in
 * `trades`). A rebuild would turn those fills into price × shares lots and replace the lots that
 * carry the broker's own results — so a synced book is never rebuilt. */
export const SYNCED_BROKERS = ["T212", "IBKR"] as const;

export const SYNCED_PORTFOLIO_MESSAGE =
  "Rebuild refused: this book is filled by the broker sync. Its lots keep the broker's own " +
  "results; a rebuild would replace them with price × shares figures.";

export function isSyncedBroker(broker: string): boolean {
  return (SYNCED_BROKERS as readonly string[]).includes(broker.toUpperCase());
}

