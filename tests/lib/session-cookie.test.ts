import { describe, it, expect, vi, beforeEach } from "vitest";

const set = vi.fn();
let proto: string | null = null;

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: vi.fn(), set, delete: vi.fn() })),
  headers: vi.fn(async () => ({ get: (name: string) => (name === "x-forwarded-proto" ? proto : null) })),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => ({ email: "a@example.com", role: "USER" })) },
    session: { deleteMany: vi.fn(async () => ({ count: 0 })), create: vi.fn(async () => ({})) },
  },
}));

import { createSession, isSecureCookie } from "@/lib/auth";

describe("isSecureCookie", () => {
  it("is off for plain http", () => {
    expect(isSecureCookie(null, undefined)).toBe(false);
    expect(isSecureCookie("http", undefined)).toBe(false);
  });
  it("is on behind an https proxy, also with a list of values", () => {
    expect(isSecureCookie("https", undefined)).toBe(true);
    expect(isSecureCookie("HTTPS, http", undefined)).toBe(true);
  });
  it("COOKIE_SECURE overrides the request in both directions", () => {
    expect(isSecureCookie(null, "true")).toBe(true);
    expect(isSecureCookie("https", "false")).toBe(false);
  });
});

describe("createSession cookie", () => {
  beforeEach(() => {
    set.mockClear();
    proto = null;
    delete process.env.COOKIE_SECURE;
  });

  it("is not Secure on http://localhost, so login works in every browser", async () => {
    await createSession("user-1");
    expect(set).toHaveBeenCalledTimes(1);
    const opts = set.mock.calls[0][2];
    expect(opts.secure).toBe(false);
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe("lax");
  });

  it("is Secure when the request came in over https", async () => {
    proto = "https";
    await createSession("user-1");
    expect(set.mock.calls[0][2].secure).toBe(true);
  });
});
