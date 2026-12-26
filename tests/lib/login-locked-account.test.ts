import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/auth/login while the account is locked.
// Until then the right password answered 423 and a wrong one 401 — the lock doubled as
// a password oracle. Now both get the same generic 401 and bcrypt still runs.

const getUserByEmail = vi.fn();
const verifyPassword = vi.fn();
const createSession = vi.fn();
const giveBack = vi.fn();
vi.mock("@/lib/auth", () => ({
  getUserByEmail: (...a: unknown[]) => getUserByEmail(...a),
  verifyPassword: (...a: unknown[]) => verifyPassword(...a),
  createSession: (...a: unknown[]) => createSession(...a),
}));
vi.mock("@/lib/rateLimit", () => ({
  authRateLimit: Object.assign(vi.fn(async () => ({ success: true })), { giveBack: (...a: unknown[]) => giveBack(...a) }),
  clientKey: () => "direct",
  DIRECT_CLIENT_KEY: "direct",
  rateLimitResponse: vi.fn(),
}));

const userUpdate = vi.fn();
const userUpdateMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: vi.fn(async () => ({ passwordHash: "stored-hash" })),
      findUnique: vi.fn(),
      update: (...a: unknown[]) => userUpdate(...a),
      updateMany: (...a: unknown[]) => userUpdateMany(...a),
    },
  },
}));

const lockedUser = () => ({
  id: "user-1",
  email: "someone@example.test",
  name: "Someone",
  role: "USER",
  isActive: true,
  passwordHash: "stored-hash",
  failedLoginAttempts: 0,
  lockedUntil: new Date(Date.now() + 10 * 60_000),
});

function login(password: string) {
  return new NextRequest("http://127.0.0.1:3173/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "someone@example.test", password }),
  });
}

describe("POST /api/auth/login — locked account", () => {
  let POST: (r: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    getUserByEmail.mockReset().mockResolvedValue(lockedUser());
    verifyPassword.mockReset();
    createSession.mockReset();
    giveBack.mockReset();
    userUpdate.mockReset();
    userUpdateMany.mockReset();
    ({ POST } = await import("@/app/api/auth/login/route"));
  });

  it("answers the same generic 401 for the right and for a wrong password", async () => {
    verifyPassword.mockResolvedValue(true);
    const right = await POST(login("the-right-password"));
    verifyPassword.mockResolvedValue(false);
    const wrong = await POST(login("a-wrong-password"));

    expect(right.status).toBe(401);
    expect(wrong.status).toBe(401);
    const rightBody = await right.json();
    expect(rightBody).toEqual(await wrong.json());
    expect(rightBody).toEqual({ success: false, error: "Invalid email or password" });
    expect(JSON.stringify(rightBody)).not.toMatch(/lock/i);
    expect(giveBack).not.toHaveBeenCalled();
  });

  it("gives the attempt back after a login that worked, never after a wrong password", async () => {
    getUserByEmail.mockResolvedValue({ ...lockedUser(), lockedUntil: null });
    userUpdateMany.mockResolvedValue({ count: 1 });
    verifyPassword.mockResolvedValue(false);
    expect((await POST(login("a-wrong-password"))).status).toBe(401);
    expect(giveBack).not.toHaveBeenCalled();
    verifyPassword.mockResolvedValue(true);
    expect((await POST(login("the-right-password"))).status).toBe(200);
    expect(giveBack).toHaveBeenCalledTimes(1);
  });

  it("still runs the password compare (timing parity) but issues no session and changes no counter", async () => {
    verifyPassword.mockResolvedValue(true);
    await POST(login("the-right-password"));
    expect(verifyPassword).toHaveBeenCalledWith("the-right-password", "stored-hash");
    expect(createSession).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
    expect(userUpdateMany).not.toHaveBeenCalled();
  });

  it("an expired lock lets the right password in again", async () => {
    getUserByEmail.mockResolvedValue({ ...lockedUser(), lockedUntil: new Date(Date.now() - 1000) });
    verifyPassword.mockResolvedValue(true);
    const res = await POST(login("the-right-password"));
    expect(res.status).toBe(200);
    expect(createSession).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/auth/login — disabled account", () => {
  let POST: (r: NextRequest) => Promise<Response>;
  const disabled = () => ({ ...lockedUser(), lockedUntil: null, isActive: false });

  beforeEach(async () => {
    getUserByEmail.mockReset().mockResolvedValue(disabled());
    verifyPassword.mockReset();
    createSession.mockReset();
    userUpdate.mockReset();
    userUpdateMany.mockReset().mockResolvedValue({ count: 1 });
    ({ POST } = await import("@/app/api/auth/login/route"));
  });

  it("answers the same generic 401 for the right and a wrong password, with the same counter write", async () => {
    verifyPassword.mockResolvedValue(true);
    const right = await POST(login("the-right-password"));
    verifyPassword.mockResolvedValue(false);
    const wrong = await POST(login("a-wrong-password"));

    expect(right.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await right.json()).toEqual(await wrong.json());
    expect(userUpdateMany).toHaveBeenCalledTimes(2);
    expect(userUpdateMany.mock.calls[0]).toEqual(userUpdateMany.mock.calls[1]);
    expect(createSession).not.toHaveBeenCalled();
  });
});
