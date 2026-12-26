import { vi } from "vitest";

// Mock Next.js server modules
vi.mock("next/headers", () => ({
  cookies: vi.fn(() => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    NextResponse: {
      json: (body: unknown, init?: ResponseInit) => {
        const res = new Response(JSON.stringify(body), {
          status: init?.status ?? 200,
          headers: {
            "content-type": "application/json",
            ...Object.fromEntries(Object.entries(init?.headers || {})),
          },
        });
        Object.defineProperty(res, "cookies", {
          value: { delete: vi.fn(), set: vi.fn() },
        });
        return res;
      },
      next: () => {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "cookies", {
          value: { delete: vi.fn(), set: vi.fn() },
        });
        return res;
      },
      redirect: (url: URL | string) => {
        const res = new Response(null, {
          status: 307,
          headers: { Location: String(url) },
        });
        Object.defineProperty(res, "cookies", {
          value: { delete: vi.fn(), set: vi.fn() },
        });
        return res;
      },
    },
  };
});

// Mock Prisma
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    watchlist: { findMany: vi.fn(), create: vi.fn() },
    portfolio: { findMany: vi.fn(), create: vi.fn() },
    position: { createMany: vi.fn() },
    trade: { createMany: vi.fn() },
    aIChat: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    aIMessage: { create: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

// Mock Redis
vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn(() => null),
  isRedisAvailable: vi.fn(() => false),
}));

// Set test env vars
process.env.JWT_SECRET = "dummy-jwt-secret-that-is-at-least-32-characters-long";
process.env.NODE_ENV = "test";
