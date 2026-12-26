/**
 * Retention. Prunes ONLY data that is not a financial record:
 *   - ai_messages / ai_chats  (AI analyst conversations) older than the cut-off
 *   - import_batches          (PDF statement staging) older than the cut-off
 *
 * NEVER touched: trades, lots, positions, dividends, portfolio_snapshots, cash_flows,
 * exchange_rates, journal_entries, price series, portfolios, users.
 *
 * import_batches: nothing references a batch (no trade, lot, dividend or cash row carries a
 * batch id; the only relation is batch -> portfolio, ON DELETE CASCADE from the portfolio side,
 * so deleting a batch cascades into nothing). BUT `file_sha256` is the "this statement was
 * already imported" guard of the PDF import, so a CONFIRMED batch keeps its row and only has
 * its extracted preview rows (the staging payload) emptied. Failed batches carry no guard value
 * and are deleted.
 *
 * Months: env RETENTION_MONTHS (default 12; "0" / "off" disables).
 */

import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export const DEFAULT_RETENTION_MONTHS = 12;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Months from the env value: unset/blank = 12, "0"/"off"/"false"/"no" or anything invalid = null (disabled). */
export function parseRetentionMonths(raw: string | undefined): number | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "") return DEFAULT_RETENTION_MONTHS;
  if (v === "off" || v === "false" || v === "no" || v === "0") return null;
  if (!/^\d+$/.test(v)) return null; // unparsable: do not delete on a guess
  const n = Number(v);
  return n > 0 ? n : null;
}

/** Cut-off = `now` minus whole calendar months (UTC). */
export function retentionCutoff(now: Date, months: number): Date {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

/** AI messages older than `cutoff`, then chats older than `cutoff` that have no message left. */
export async function pruneAiChats(cutoff: Date): Promise<{ messages: number; chats: number }> {
  const messages = await prisma.aIMessage.deleteMany({ where: { createdAt: { lt: cutoff } } });
  const chats = await prisma.aIChat.deleteMany({
    where: { createdAt: { lt: cutoff }, messages: { none: {} } },
  });
  return { messages: messages.count, chats: chats.count };
}

/** Failed batches deleted; confirmed batches keep the row (sha256 guard) and lose the preview rows. */
export async function pruneImportBatches(cutoff: Date): Promise<{ failedDeleted: number; confirmedEmptied: number }> {
  const failed = await prisma.importBatch.deleteMany({
    where: { status: "failed", updatedAt: { lt: cutoff } },
  });
  const confirmed = await prisma.importBatch.updateMany({
    where: { status: "confirmed", confirmedAt: { lt: cutoff }, updatedAt: { lt: cutoff } },
    data: { rows: [] },
  });
  return { failedDeleted: failed.count, confirmedEmptied: confirmed.count };
}

export interface RetentionResult {
  messages: number;
  chats: number;
  batchesDeleted: number;
  batchesEmptied: number;
}

export async function runRetention(now: Date, months: number): Promise<RetentionResult> {
  const cutoff = retentionCutoff(now, months);
  const ai = await pruneAiChats(cutoff);
  const batches = await pruneImportBatches(cutoff);
  return {
    messages: ai.messages,
    chats: ai.chats,
    batchesDeleted: batches.failedDeleted,
    batchesEmptied: batches.confirmedEmptied,
  };
}

let lastRun = 0;

/** At most once per 24 h per process. Never throws. Returns null when skipped or disabled. */
export async function maybeRunRetention(
  now: Date = new Date(),
  env: string | undefined = process.env.RETENTION_MONTHS,
): Promise<RetentionResult | null> {
  const months = parseRetentionMonths(env);
  if (months === null) return null;
  if (lastRun !== 0 && now.getTime() - lastRun < DAY_MS) return null;
  lastRun = now.getTime(); // claimed before the first await
  try {
    const res = await runRetention(now, months);
    logger.info("retention done", { months, ...res });
    return res;
  } catch (e) {
    logger.warn("retention failed", { error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** Test helper: forget the 24 h claim. */
export function resetRetentionGuard(): void {
  lastRun = 0;
}
