import { NextRequest } from "next/server";
import { z } from "zod";
import { createSession, deleteSession } from "@/lib/auth";
import { apiError, apiSuccess } from "@/lib/api-response";
import { requestIdOf } from "@/lib/logger";
import { routeLogger as logger } from "@/lib/routeLogger";
import { rateLimitResponse, setupRateLimit } from "@/lib/rateLimit";
import { createOwner, openDemo, SetupDoneError } from "@/lib/setup";
import { setupSchema } from "@/lib/validation/schemas";

/**
 * First start, before any login exists: open the demo, or create your login. Public by nature,
 * so it answers 409 for good as soon as an owner exists. Until then whoever reaches the page can set
 * it up; compose publishes it on this computer only (127.0.0.1).
 */
export async function POST(request: NextRequest) {
  const requestId = requestIdOf(request);
  const limited = await setupRateLimit(request);
  if (!limited.success) return rateLimitResponse(limited, "Too many attempts. Please wait a minute.");
  try {
    const body = setupSchema.parse(await request.json());
    const user = body.mode === "demo" ? await openDemo() : await createOwner(body.email, body.password, body.baseCurrency);
    await deleteSession(); // the demo session, when somebody moves on to their own books
    await createSession(user.id, request.headers.get("user-agent") ?? undefined);
    logger.info("setup ok", { route: "/api/setup", userId: user.id, requestId });
    return apiSuccess({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) return apiError(err.issues[0].message, 400);
    if (err instanceof SetupDoneError) return apiError("Trading desk is already set up. Sign in instead.", 409);
    logger.error("setup failed", { route: "/api/setup", requestId, error: err instanceof Error ? err.message : String(err) });
    return apiError("Internal server error", 500);
  }
}
