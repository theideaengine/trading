import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { ONE_AUTH_METHOD, verifyCronSecret } from "@/lib/cronAuth";
import {
  SYNC_OWNER_ONLY,
  brokerBookOwners,
  brokerSyncStatus,
  isBrokerSyncOwner,
  syncBrokers,
} from "@/lib/services/brokerSync";
import { routeLogger as logger } from "@/lib/routeLogger";

/**
 * GET /api/portfolio/sync — per-broker status: configured, last sync, positions in the
 * synced book, plus `canSync` (only the broker owner may run a session sync).
 */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const [brokers, canSync] = await Promise.all([brokerSyncStatus(userId), isBrokerSyncOwner(userId)]);
  return apiSuccess({ brokers, canSync, ...(canSync ? {} : { reason: SYNC_OWNER_ONLY }) });
}

/**
 * POST /api/portfolio/sync — read-only pull from Trading 212 (live) and IBKR Flex (end of day).
 * Auth: a user session — the broker owner only (`isBrokerSyncOwner`, else 403); syncs that
 * user, creating the broker books on the first pull — OR x-cron-secret, timing-safe against
 * CRON_SECRET and fail-closed (503 when unset) — the unattended run: syncs only the users
 * who already OWN a broker book and never creates one. Both at once → 409 (ONE_AUTH_METHOD).
 */
export async function POST(request: NextRequest) {
  let userId: string | null = null;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    const cron = verifyCronSecret(request.headers.get("x-cron-secret"));
    if (!cron.ok) return apiError(cron.error, cron.status);
  }

  if (userId) {
    if (request.headers.get("x-cron-secret")) return apiError(ONE_AUTH_METHOD, 409);
    if (!(await isBrokerSyncOwner(userId))) return apiError(SYNC_OWNER_ONLY, 403);
    const results = await syncBrokers(userId);
    return apiSuccess({ results });
  }

  const owners = await brokerBookOwners();
  const runs = [];
  for (const owner of owners) {
    runs.push({ userId: owner, results: await syncBrokers(owner, { createBooks: false }) });
  }
  logger.info("cron broker sync", {
    owners: owners.length,
    ok: runs.flatMap((r) => r.results).filter((r) => r.ok).length,
  });
  return apiSuccess({ cron: true, runs });
}
