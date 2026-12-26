/**
 * Refresh on open. Nothing has to be scheduled: the dashboard layout calls `refreshOnOpen`
 * through `after()`. When the user has no portfolio snapshot for today, the daily work
 * runs in the background — broker sync (read-only),
 * FX refresh, snapshot, alert check. Never blocks the render.
 *
 * Guard: one attempt per user per day per process, claimed SYNCHRONOUSLY before the first
 * await, so two dashboard loads in the same tick cannot both start it. A container restart
 * falls back on the "snapshot for today exists" check.
 */

import { isBrokerSyncOwner, syncBrokers } from "@/lib/services/brokerSync";
import { refreshRates } from "@/lib/services/forex";
import { hasSnapshotOn, snapshotDay, takeSnapshots } from "@/lib/services/portfolioSnapshot";
import { checkAlerts } from "@/lib/services/alertCheck";
import { logger } from "@/lib/logger";
import { maybeRunRetention } from "@/lib/retention";

export type RefreshOutcome = "ran" | "claimed" | "fresh" | "failed";

export interface DailyGuardDeps {
  /** Snapshot day key for `now` (same calendar day as `portfolio_snapshots.date`). */
  dayKey: (now: Date) => string;
  hasSnapshot: (userId: string, now: Date) => Promise<boolean>;
  run: (userId: string) => Promise<void>;
}

/**
 * `claimed` = already started (or finished) today in this process; `fresh` = today's snapshot
 * exists, nothing to do; `ran` = the refresh ran; `failed` = it threw (logged, not retried today).
 */
export function createDailyGuard(deps: DailyGuardDeps) {
  const claims = new Map<string, string>(); // userId → day key
  return async function trigger(userId: string, now: Date = new Date()): Promise<RefreshOutcome> {
    const day = deps.dayKey(now);
    if (claims.get(userId) === day) return "claimed";
    claims.set(userId, day); // before any await — concurrent loads see the claim
    let fresh: boolean;
    try {
      fresh = await deps.hasSnapshot(userId, now);
    } catch (e) {
      claims.delete(userId); // the DB was not reachable: let the next page load try again
      logger.warn("refresh-on-open: snapshot lookup failed", { userId, error: e instanceof Error ? e.message : String(e) });
      return "failed";
    }
    if (fresh) return "fresh";
    try {
      await deps.run(userId);
      return "ran";
    } catch (e) {
      logger.error("refresh-on-open failed", { userId, error: e instanceof Error ? e.message : String(e) });
      return "failed";
    }
  };
}

/** The old cron sequence for one user. Each step is best effort — the snapshot still runs on
 * the last synced values when a broker is down. */
export async function runDailyRefresh(userId: string): Promise<void> {
  const started = Date.now();
  const step = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      logger.warn(`refresh-on-open: ${name} failed`, { userId, error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  };

  const sync = (await isBrokerSyncOwner(userId))
    ? await step("broker sync", () => syncBrokers(userId, { createBooks: false }))
    : null;
  const rates = await step("fx refresh", () => refreshRates());
  const snap = await step("snapshot", () => takeSnapshots(userId));
  const alerts = await step("alert check", () => checkAlerts({ userId }));

  logger.info("refresh-on-open done", {
    userId,
    ms: Date.now() - started,
    sync: sync?.map((r) => `${r.broker}:${r.ok ? "ok" : "fail"}`).join(",") ?? "not owner",
    fxRates: rates?.length ?? null,
    snapshots: snap?.portfolios.length ?? null,
    alertsChecked: alerts?.checked ?? null,
  });
}

const guard = createDailyGuard({
  dayKey: (now) => snapshotDay(now).toISOString().slice(0, 10),
  hasSnapshot: (userId, now) => hasSnapshotOn(userId, snapshotDay(now)),
  run: runDailyRefresh,
});

/** Called from `after()` in the dashboard layout. Never throws. */
export function refreshOnOpen(userId: string, now: Date = new Date()): Promise<RefreshOutcome> {
  void maybeRunRetention(now); // non-financial data only, once per 24 h per process, never throws
  return guard(userId, now);
}
