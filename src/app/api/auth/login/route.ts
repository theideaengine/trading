import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserByEmail, verifyPassword, createSession } from "@/lib/auth";
import { authRateLimit, clientKey, DIRECT_CLIENT_KEY, rateLimitResponse } from "@/lib/rateLimit";
import { clearFailures, lockState, registerFailure } from "@/lib/lockout";
import { loginSchema } from "@/lib/validation/schemas";
import { apiSuccess, apiError } from "@/lib/api-response";
import { requestIdOf } from "@/lib/logger";
import { routeLogger as logger } from "@/lib/routeLogger";

// Fallback for the unknown-email path when the users table is empty: a real
// bcrypt hash (cost 12) of a throwaway string. The result is never used.
const DUMMY_HASH = "$2b$12$BwSQb.begMCVRZmtjSTIwOCWPEzdaa57btFgQ0mOH//FQKSQLhHJ2";

export async function POST(request: NextRequest) {
  const requestId = requestIdOf(request);
  try {
    const rateLimitResult = await authRateLimit(request);
    if (!rateLimitResult.success) {
      return rateLimitResponse(
        rateLimitResult,
        "Too many login attempts. Please try again in 15 minutes.",
      );
    }

    const body = await request.json();
    const { email, password } = loginSchema.parse(body);

    const user = await getUserByEmail(email);
    if (!user) {
      // Same cost as a wrong password on a real account, so a caller cannot time
      // which emails exist: verify against a STORED hash and discard the result
      // (the dummy only covers an empty users table).
      const any = await prisma.user.findFirst({ select: { passwordHash: true } });
      await verifyPassword(password, any?.passwordHash ?? DUMMY_HASH);
      logger.warn("login failed: unknown account", { route: "/api/auth/login", requestId });
      return apiError("Invalid email or password", 401);
    }

    // The lock is decided BEFORE the password result is used, so a locked account
    // stays locked even for whoever has the right password. While it is locked every
    // caller gets the same generic 401, whatever the password: a different
    // answer for the right one would turn the lock into a password oracle.
    // bcrypt still runs so the timing matches the unlocked path; its result is
    // not used and not logged.
    const locked = lockState(user.lockedUntil);
    const passwordOk = await verifyPassword(password, user.passwordHash);
    if (locked.locked) {
      logger.warn("login refused: account locked", {
        route: "/api/auth/login",
        userId: user.id,
        requestId,
        minutesLeft: locked.minutesLeft,
      });
      return apiError("Invalid email or password", 401);
    }

    // A disabled account is treated exactly like a wrong password, right password or not: same answer, same
    // counter writes, so nobody can learn the account's state. Only the log says which it was.
    if (!passwordOk || !user.isActive) {
      // The attempt that trips the lock reads like any other wrong password.
      const after = await registerFailure(user.id, user.failedLoginAttempts);
      const reason = !user.isActive ? "login refused: account disabled" : "login failed: wrong password";
      logger.warn(after.locked ? "login failed: lock tripped" : reason, {
        route: "/api/auth/login",
        userId: user.id,
        requestId,
      });
      return apiError("Invalid email or password", 401);
    }

    // Clears the counter and stamps lastLoginAt in one write.
    await clearFailures(user.id);

    const userAgent = request.headers.get("user-agent") || undefined;
    // Only a proxy we trust may tell us the client address (TRUST_PROXY_HOPS, or
    // TRUST_PROXY=1 = one hop); otherwise the header is caller-controlled and is not
    // recorded. Same right-to-left pick as the rate-limit key — the leftmost XFF entry
    // is client-supplied even behind a trusted proxy.
    const clientAddr = clientKey(request);
    const ipAddress = clientAddr === DIRECT_CLIENT_KEY ? undefined : clientAddr;
    await createSession(user.id, userAgent, ipAddress);
    // The limit is there for guesses: signing in and out on one day must not lock the owner out.
    await authRateLimit.giveBack(request);
    logger.info("login ok", { route: "/api/auth/login", userId: user.id, requestId });

    return apiSuccess({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return apiError(error.issues[0].message, 400);
    }
    // Fail-closed: anything that stops us reading or writing the lockout state
    // ends the request without a session.
    logger.error("login failed closed", {
      route: "/api/auth/login",
      requestId,
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("An error occurred during login", 500);
  }
}
