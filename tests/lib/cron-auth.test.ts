import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { verifyCronSecret } from "@/lib/cronAuth";

// Fail-closed gate for the three cron routes. Both sides are SHA-256 hashed
// before timingSafeEqual, so a length mismatch compares (and fails) instead of
// throwing — a throw would leak the secret's length.

const SECRET = "a-real-cron-secret-of-reasonable-length-0123456789";

beforeEach(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("verifyCronSecret", () => {
  it("answers 503 when CRON_SECRET is not configured, even with a header present", () => {
    vi.stubEnv("CRON_SECRET", "");
    delete process.env.CRON_SECRET;
    expect(verifyCronSecret("anything")).toEqual({
      ok: false,
      status: 503,
      error: "Cron endpoint disabled: CRON_SECRET not configured",
    });
  });

  it("treats an empty CRON_SECRET the same as unset (never an open endpoint)", () => {
    vi.stubEnv("CRON_SECRET", "");
    expect(verifyCronSecret("")).toMatchObject({ ok: false, status: 401 }); // no header checked first
    expect(verifyCronSecret("x")).toMatchObject({ ok: false, status: 503 });
  });

  it("answers 401 with no header, before looking at the env", () => {
    delete process.env.CRON_SECRET;
    expect(verifyCronSecret(null)).toEqual({ ok: false, status: 401, error: "Unauthorized" });
    expect(verifyCronSecret("")).toEqual({ ok: false, status: 401, error: "Unauthorized" });
    vi.stubEnv("CRON_SECRET", SECRET);
    expect(verifyCronSecret(null)).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("answers 401 on a mismatch of the same length", () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    const wrong = SECRET.slice(0, -1) + (SECRET.endsWith("9") ? "8" : "9");
    expect(wrong).toHaveLength(SECRET.length);
    expect(verifyCronSecret(wrong)).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("answers 401 and does not throw when the lengths differ (timing-safe path)", () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    expect(() => verifyCronSecret("x")).not.toThrow();
    expect(verifyCronSecret("x")).toEqual({ ok: false, status: 401, error: "Unauthorized" });
    expect(verifyCronSecret(SECRET + "-longer")).toEqual({ ok: false, status: 401, error: "Unauthorized" });
    expect(verifyCronSecret(SECRET.slice(0, 5))).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("is case-sensitive and does not trim", () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    expect(verifyCronSecret(SECRET.toUpperCase()).ok).toBe(false);
    expect(verifyCronSecret(` ${SECRET}`).ok).toBe(false);
    expect(verifyCronSecret(`${SECRET}\n`).ok).toBe(false);
  });

  it("answers ok on an exact match", () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    expect(verifyCronSecret(SECRET)).toEqual({ ok: true });
  });

  it("reads the env at call time, not at import", () => {
    vi.stubEnv("CRON_SECRET", "first-secret-value-that-is-long-enough");
    expect(verifyCronSecret("first-secret-value-that-is-long-enough").ok).toBe(true);
    vi.stubEnv("CRON_SECRET", "second-secret-value-that-is-long-enough");
    expect(verifyCronSecret("first-secret-value-that-is-long-enough").ok).toBe(false);
    expect(verifyCronSecret("second-secret-value-that-is-long-enough").ok).toBe(true);
  });
});
