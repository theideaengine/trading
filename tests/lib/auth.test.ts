import { describe, it, expect, vi } from "vitest";
import {
  hashPassword,
  verifyPassword,
  createToken,
  verifyToken,
} from "@/lib/auth";

// Only test pure functions — createSession/getSession/deleteSession need cookies() which are mocked in setup

describe("hashPassword", () => {
  it("returns a bcrypt hash", async () => {
    const hash = await hashPassword("mypassword");
    expect(hash).toMatch(/^\$2[aby]?\$\d{2}\$/);
    expect(hash).not.toBe("mypassword");
  });

  it("produces different hashes for same password (salt)", async () => {
    const hash1 = await hashPassword("mypassword");
    const hash2 = await hashPassword("mypassword");
    expect(hash1).not.toBe(hash2);
  });
});

describe("verifyPassword", () => {
  it("returns true for correct password", async () => {
    const hash = await hashPassword("correctpassword");
    const result = await verifyPassword("correctpassword", hash);
    expect(result).toBe(true);
  });

  it("returns false for wrong password", async () => {
    const hash = await hashPassword("correctpassword");
    const result = await verifyPassword("wrongpassword", hash);
    expect(result).toBe(false);
  });

  it("returns false for empty password", async () => {
    const hash = await hashPassword("correctpassword");
    const result = await verifyPassword("", hash);
    expect(result).toBe(false);
  });
});

describe("createToken / verifyToken", () => {
  it("creates a valid JWT that can be verified", async () => {
    const payload = {
      userId: "user-123",
      email: "test@example.com",
      role: "USER",
    };
    const token = await createToken(payload);

    expect(typeof token).toBe("string");
    expect(token.split(".")).toHaveLength(3); // JWT has 3 parts

    const verified = await verifyToken(token);
    expect(verified).not.toBeNull();
    expect(verified!.userId).toBe("user-123");
    expect(verified!.email).toBe("test@example.com");
    expect(verified!.role).toBe("USER");
  });

  it("two tokens for the same user in the same second are different (sessions.token is unique)", async () => {
    const payload = { userId: "u1", email: "a@b.com", role: "USER" };
    const [a, b] = await Promise.all([createToken(payload), createToken(payload)]);
    expect(a).not.toBe(b);
  });

  it("includes iat and exp claims", async () => {
    const token = await createToken({
      userId: "u1",
      email: "a@b.com",
      role: "USER",
    });
    const verified = await verifyToken(token);

    expect(verified).not.toBeNull();
    expect(verified!.iat).toBeDefined();
    expect(verified!.exp).toBeDefined();
    // exp should be ~24h after iat
    const diff = (verified!.exp as number) - (verified!.iat as number);
    expect(diff).toBe(86400); // 24 hours in seconds
  });

  it("returns null for tampered token", async () => {
    const token = await createToken({
      userId: "u1",
      email: "a@b.com",
      role: "USER",
    });
    const tampered = token.slice(0, -5) + "XXXXX";
    const result = await verifyToken(tampered);
    expect(result).toBeNull();
  });

  it("returns null for completely invalid token", async () => {
    const result = await verifyToken("not.a.jwt");
    expect(result).toBeNull();
  });

  it("returns null for empty string", async () => {
    const result = await verifyToken("");
    expect(result).toBeNull();
  });

  it("throws if JWT_SECRET is not set", async () => {
    const original = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;

    // _jwtSecret is cached inside the module, so reset the module cache and import a fresh copy
    vi.resetModules();

    // Re-import to get fresh module
    const freshAuth = await import("@/lib/auth");

    await expect(
      freshAuth.createToken({ userId: "u1", email: "a@b.com", role: "USER" }),
    ).rejects.toThrow("JWT_SECRET environment variable is required");

    process.env.JWT_SECRET = original;
  });
});
