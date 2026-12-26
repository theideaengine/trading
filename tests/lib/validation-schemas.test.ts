import { describe, it, expect } from "vitest";
import {
  loginSchema,
  tickerSchema,
  screenerFiltersSchema,
  watchlistSchema,
  watchlistItemSchema,
  aiChatSchema,
} from "@/lib/validation/schemas";

describe("loginSchema", () => {
  it("accepts valid credentials", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "password123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid email", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "password123",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty email", () => {
    const result = loginSchema.safeParse({
      email: "",
      password: "password123",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty password", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing fields", () => {
    expect(loginSchema.safeParse({}).success).toBe(false);
    expect(loginSchema.safeParse({ email: "test@example.com" }).success).toBe(
      false,
    );
    expect(loginSchema.safeParse({ password: "test" }).success).toBe(false);
  });
});

describe("tickerSchema", () => {
  it("accepts valid tickers", () => {
    expect(tickerSchema.safeParse("AAPL").success).toBe(true);
    expect(tickerSchema.safeParse("MSFT").success).toBe(true);
    expect(tickerSchema.safeParse("BRK.B").success).toBe(true);
    expect(tickerSchema.safeParse("SPY").success).toBe(true);
    expect(tickerSchema.safeParse("A").success).toBe(true);
  });

  it("rejects empty string", () => {
    expect(tickerSchema.safeParse("").success).toBe(false);
  });

  it("rejects lowercase", () => {
    expect(tickerSchema.safeParse("aapl").success).toBe(false);
  });

  it("rejects special characters", () => {
    expect(tickerSchema.safeParse("AA@PL").success).toBe(false);
    expect(tickerSchema.safeParse("MS FT").success).toBe(false);
    expect(tickerSchema.safeParse("GO-OG").success).toBe(false);
  });

  it("rejects tickers over 10 characters", () => {
    expect(tickerSchema.safeParse("ABCDEFGHIJK").success).toBe(false);
  });
});

describe("screenerFiltersSchema", () => {
  it("accepts empty object with defaults", () => {
    const result = screenerFiltersSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.limit).toBe(50);
      expect(result.data.offset).toBe(0);
    }
  });

  it("accepts valid filters", () => {
    const result = screenerFiltersSchema.safeParse({
      minMarketCap: 1000000000,
      maxMarketCap: 100000000000,
      sector: "Technology",
      limit: 25,
      offset: 10,
    });
    expect(result.success).toBe(true);
  });

  it("rejects limit below 1", () => {
    expect(screenerFiltersSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(screenerFiltersSchema.safeParse({ limit: -1 }).success).toBe(false);
  });

  it("rejects limit above 100", () => {
    expect(screenerFiltersSchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it("rejects negative offset", () => {
    expect(screenerFiltersSchema.safeParse({ offset: -1 }).success).toBe(false);
  });
});

describe("watchlistSchema", () => {
  it("accepts valid name", () => {
    expect(watchlistSchema.safeParse({ name: "My Watchlist" }).success).toBe(
      true,
    );
  });

  it("rejects empty name", () => {
    expect(watchlistSchema.safeParse({ name: "" }).success).toBe(false);
  });

  it("rejects name over 100 chars", () => {
    expect(watchlistSchema.safeParse({ name: "x".repeat(101) }).success).toBe(
      false,
    );
  });
});

describe("watchlistItemSchema", () => {
  it("accepts valid item", () => {
    expect(watchlistItemSchema.safeParse({ ticker: "AAPL" }).success).toBe(
      true,
    );
    expect(
      watchlistItemSchema.safeParse({
        ticker: "AAPL",
        notes: "Buy the dip",
        targetPrice: 150.5,
      }).success,
    ).toBe(true);
  });

  it("rejects invalid ticker", () => {
    expect(watchlistItemSchema.safeParse({ ticker: "" }).success).toBe(false);
    expect(watchlistItemSchema.safeParse({ ticker: "aapl" }).success).toBe(
      false,
    );
  });

  it("rejects notes over 500 chars", () => {
    expect(
      watchlistItemSchema.safeParse({ ticker: "AAPL", notes: "x".repeat(501) })
        .success,
    ).toBe(false);
  });

  it("rejects non-positive targetPrice", () => {
    expect(
      watchlistItemSchema.safeParse({ ticker: "AAPL", targetPrice: 0 }).success,
    ).toBe(false);
    expect(
      watchlistItemSchema.safeParse({ ticker: "AAPL", targetPrice: -10 })
        .success,
    ).toBe(false);
  });
});

describe("aiChatSchema", () => {
  it("accepts valid message", () => {
    expect(aiChatSchema.safeParse({ message: "Analyze AAPL" }).success).toBe(
      true,
    );
  });

  it("accepts message with chatId and ticker", () => {
    const result = aiChatSchema.safeParse({
      message: "What are the risks?",
      chatId: "550e8400-e29b-41d4-a716-446655440000",
      ticker: "AAPL",
    });
    expect(result.success).toBe(true);
  });

  it("rejects empty message", () => {
    expect(aiChatSchema.safeParse({ message: "" }).success).toBe(false);
  });

  it("rejects message over 2000 chars", () => {
    expect(aiChatSchema.safeParse({ message: "x".repeat(2001) }).success).toBe(
      false,
    );
  });

  it("rejects invalid chatId (non-UUID)", () => {
    expect(
      aiChatSchema.safeParse({ message: "test", chatId: "not-a-uuid" }).success,
    ).toBe(false);
  });

  it("allows null/undefined chatId and ticker", () => {
    expect(
      aiChatSchema.safeParse({ message: "test", chatId: null, ticker: null })
        .success,
    ).toBe(true);
    expect(
      aiChatSchema.safeParse({ message: "test", chatId: undefined }).success,
    ).toBe(true);
  });
});
