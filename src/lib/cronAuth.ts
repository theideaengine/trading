import { createHash, timingSafeEqual } from "node:crypto";

/** A session request must not ALSO carry x-cron-secret: any header value skips the
 * proxy's Origin (CSRF) check, so the two auth paths stay separate — the four cron
 * routes answer 409 with this message when both are present. */
export const ONE_AUTH_METHOD = "Use one auth method: a session or x-cron-secret, not both.";

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

/**
 * Validate an x-cron-secret header against CRON_SECRET — fail closed.
 *
 * - No header             → 401 (caller should have tried session auth first)
 * - CRON_SECRET unset     → 503 (cron path disabled, never open)
 * - Header mismatch       → 401
 *
 * Both sides are SHA-256 hashed before timingSafeEqual so the comparison is
 * constant-time and never throws on length mismatch (which would itself leak
 * the secret's length).
 */
export function verifyCronSecret(headerValue: string | null): CronAuthResult {
  if (!headerValue) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const envSecret = process.env.CRON_SECRET;
  if (!envSecret) {
    return {
      ok: false,
      status: 503,
      error: "Cron endpoint disabled: CRON_SECRET not configured",
    };
  }

  const a = createHash("sha256").update(headerValue).digest();
  const b = createHash("sha256").update(envSecret).digest();
  if (!timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}
