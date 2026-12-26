import { createHash, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { prisma } from "./prisma";
import {
  getCachedSession,
  setCachedSession,
  invalidateCachedSession,
  type CachedSession,
} from "./sessionCache";
import { signHs256, verifyHs256 } from "./auth-core";
import { jwtSecretKey } from "./jwtSecret";

// Re-export so external `import { hashPassword } from "@/lib/auth"` consumers
// and internal callers both resolve.
export { hashPassword, verifyPassword } from "./auth-core";

let _jwtSecret: Uint8Array | null = null;

function getJWTSecret(): Uint8Array {
  _jwtSecret ??= jwtSecretKey();
  return _jwtSecret;
}

/**
 * `sessions.token` holds sha256(jwt), never the JWT itself, so a database dump
 * or backup carries no usable session. The cookie carries the raw JWT; only the
 * lookup key is hashed.
 */
export function sessionKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const SESSION_COOKIE = "tradingdesk_session";
const SESSION_DURATION = 24 * 60 * 60 * 1000;

/**
 * The session cookie is marked Secure only when the browser reached the app over https
 * (a reverse proxy sets x-forwarded-proto) or when COOKIE_SECURE=true says so. Over plain
 * http://localhost a Secure cookie is dropped by some browsers and login would loop.
 * COOKIE_SECURE=false forces it off.
 */
export function isSecureCookie(forwardedProto: string | null | undefined, override = process.env.COOKIE_SECURE): boolean {
  if (override === "true") return true;
  if (override === "false") return false;
  return (forwardedProto ?? "").split(",")[0].trim().toLowerCase() === "https";
}

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
  [key: string]: unknown;
}

export async function createToken(payload: TokenPayload): Promise<string> {
  // A unique id per token: two sessions for the same user in the same second (setup then login) would
  // otherwise be byte-identical and collide on the unique `sessions.token` column.
  return signHs256(payload, getJWTSecret(), { expiresIn: "24h", jti: randomUUID() });
}

export async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const payload = await verifyHs256(token, getJWTSecret());
    return payload as unknown as TokenPayload;
  } catch {
    return null;
  }
}

export async function createSession(
  userId: string,
  userAgent?: string,
  ipAddress?: string,
): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true },
  });

  const token = await createToken({
    userId,
    email: user?.email ?? "",
    role: user?.role ?? "USER",
  });

  const expiresAt = new Date(Date.now() + SESSION_DURATION);

  // Expired rows were only ever removed when their own token came back, so they
  // piled up. Best-effort: never blocks a login.
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});

  await prisma.session.create({
    data: { userId, token: sessionKey(token), expiresAt, userAgent, ipAddress },
  });

  const cookieStore = await cookies();
  const requestHeaders = await headers();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureCookie(requestHeaders.get("x-forwarded-proto")),
    sameSite: "lax",
    expires: expiresAt,
    path: "/",
  });

  return token;
}

export async function getSession(): Promise<{
  userId: string;
  user: { id: string; email: string; name: string | null; role: string };
} | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;

  if (!token) return null;

  const payload = await verifyToken(token);
  if (!payload) return null;

  const key = sessionKey(token);
  const cachedSession = await getCachedSession(key);
  if (cachedSession) {
    return { userId: cachedSession.userId, user: cachedSession.user };
  }

  const session = await prisma.session.findUnique({
    where: { token: key },
    include: {
      user: { select: { id: true, email: true, name: true, role: true } },
    },
  });

  if (!session || session.expiresAt < new Date()) {
    if (session) {
      await prisma.session.delete({ where: { id: session.id } });
      await invalidateCachedSession(key);
    }
    return null;
  }

  const sessionToCache: CachedSession = {
    userId: session.userId,
    user: session.user,
    expiresAt: session.expiresAt.getTime(),
  };
  await setCachedSession(key, sessionToCache);

  return { userId: session.userId, user: session.user };
}

export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;

  if (token) {
    const key = sessionKey(token);
    await prisma.session.deleteMany({ where: { token: key } });
    await invalidateCachedSession(key);
  }

  cookieStore.delete(SESSION_COOKIE);
}

export async function verifyAuth(): Promise<{
  userId: string;
  user: { id: string; email: string; name: string | null; role: string };
}> {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  return session;
}

export async function getUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email: email.toLowerCase() } });
}

export async function updateLastLogin(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });
}
