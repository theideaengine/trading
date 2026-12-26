import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildStockContext } from "@/lib/services/aiAnalyst";

// Mock global fetch. AI is OFF unless LLM_PROVIDER=ollama and OLLAMA_MODEL are set; the
// first block checks the off paths, the last block the Ollama path.
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// aiAnalyst keeps its circuit breaker (failure count + open-until) in module state.
// A fresh module per test means a run of failing cases can never trip the
// breaker for a later test.
beforeEach(() => {
  mockFetch.mockReset();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("AI switched off (the default)", () => {
  it("answers with the how-to-switch-on message and sends nothing", async () => {
    vi.stubEnv("LLM_PROVIDER", "");
    const { analyzeWithOllama, aiEnabled } = await import("@/lib/services/aiAnalyst");
    expect(aiEnabled()).toBe(false);

    const result = await analyzeWithOllama({ message: "Analyze this stock" });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.error).toBe(true);
    expect(result.model).toBe("off");
    expect(result.content).toContain("LLM_PROVIDER=ollama");
  });

  it("is still off when the provider is set but no model name is", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_MODEL", "");
    const { analyzeWithOllama, aiEnabled, generateText, AiOffError } = await import("@/lib/services/aiAnalyst");
    expect(aiEnabled()).toBe(false);
    const result = await analyzeWithOllama({ message: "Test" });
    expect(result.content).toContain("OLLAMA_MODEL");
    await expect(generateText("p")).rejects.toBeInstanceOf(AiOffError);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("buildStockContext", () => {
  it("builds context with all fields", () => {
    const context = buildStockContext({
      companyName: "Apple Inc",
      price: 185.5,
      marketCap: 2900000000000,
      peRatio: 28.5,
      dividendYield: 0.0055,
      sector: "Technology",
      industry: "Consumer Electronics",
      revenue: 394000000000,
      netIncome: 97000000000,
      grossMargin: 0.445,
      netMargin: 0.246,
      debtEquity: 1.87,
      roe: 1.47,
      dcfValue: 165.3,
    });

    expect(context).toContain("Company: Apple Inc");
    expect(context).toContain("Price: $185.50");
    expect(context).toContain("Market Cap: $2900.0B");
    expect(context).toContain("P/E Ratio: 28.5");
    expect(context).toContain("Dividend Yield: 0.55%");
    expect(context).toContain("Sector: Technology");
    expect(context).toContain("Industry: Consumer Electronics");
    expect(context).toContain("Revenue: $394.0B");
    expect(context).toContain("Net Income: $97.0B");
    expect(context).toContain("Gross Margin: 44.5%");
    expect(context).toContain("Net Margin: 24.6%");
    expect(context).toContain("Debt/Equity: 1.87");
    expect(context).toContain("ROE: 147.0%");
    expect(context).toContain("DCF Fair Value: $165.30");
  });

  it("skips null/undefined fields", () => {
    const context = buildStockContext({
      companyName: "Test Corp",
      price: 50.0,
      peRatio: null,
      dividendYield: null,
      dcfValue: null,
    });

    expect(context).toContain("Company: Test Corp");
    expect(context).toContain("Price: $50.00");
    expect(context).not.toContain("P/E");
    expect(context).not.toContain("Dividend");
    expect(context).not.toContain("DCF");
  });

  it("returns empty string for empty data", () => {
    const context = buildStockContext({});
    expect(context).toBe("");
  });
});

describe("LLM_PROVIDER=ollama", () => {
  // The provider is read at module load — re-import with the env set.
  async function load() {
    vi.resetModules();
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_MODEL", "qwen-test");
    // Blank the host variable so the default is tested.
    vi.stubEnv("OLLAMA_HOST", "");
    return import("@/lib/services/aiAnalyst");
  }

  it("sends plain completions to Ollama, streamed (undici drops a request after 300 s without headers)", async () => {
    const { analyzeWithOllama } = await load();
    mockFetch.mockResolvedValueOnce(
      new Response('{"message":{"content":"local "}}\n{"message":{"content":"answer"}}\n{"done":true}'),
    );
    const result = await analyzeWithOllama({ message: "Analyze" });
    expect(result).toMatchObject({ content: "local answer", model: "qwen-test" });
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("http://host.docker.internal:11434/api/chat");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: "qwen-test", stream: true, think: false });
    expect(body.messages[0].content).toContain("research assistant");
    expect(body.messages[1].content).toBe("Analyze");
  });

  it("includes ticker and context in the prompt when provided", async () => {
    const { analyzeWithOllama } = await load();
    mockFetch.mockResolvedValueOnce(new Response('{"message":{"content":"ok"}}\n'));
    await analyzeWithOllama({ message: "Is this a good buy?", ticker: "AAPL", context: "Price: $185" });
    const prompt = JSON.parse(mockFetch.mock.calls[0][1].body).messages[1].content;
    expect(prompt).toContain("Stock: AAPL");
    expect(prompt).toContain("Context data:");
    expect(prompt).toContain("Price: $185");
  });

  it("returns a safe fallback message when Ollama is down", async () => {
    const { analyzeWithOllama } = await load();
    mockFetch.mockRejectedValueOnce(new Error("fetch failed"));
    const result = await analyzeWithOllama({ message: "Test" });
    expect(result.error).toBe(true);
    expect(result.model).toBe("fallback");
    expect(result.content).toContain("temporarily unavailable");
    expect(result.content).not.toContain("fetch failed");
  });

  it("returns the fallback on a non-200 response", async () => {
    const { analyzeWithOllama } = await load();
    mockFetch.mockResolvedValueOnce(new Response("boom", { status: 500, statusText: "Internal Server Error" }));
    const result = await analyzeWithOllama({ message: "Test" });
    expect(result.error).toBe(true);
    expect(result.model).toBe("fallback");
  });

  it("treats an empty answer as a failure", async () => {
    const { analyzeWithOllama } = await load();
    mockFetch.mockResolvedValueOnce(new Response('{"message":{"content":"   "}}\n'));
    const result = await analyzeWithOllama({ message: "Test" });
    expect(result.error).toBe(true);
  });

  it("readOllamaStream joins chunks split across reads and throws on an error line", async () => {
    const { readOllamaStream } = await load();
    const enc = new TextEncoder();
    const split = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode('{"message":{"content":"Hel'));
        c.enqueue(enc.encode('lo"}}\n{"message":{"content":" world"}}'));
        c.close();
      },
    });
    await expect(readOllamaStream(new Response(split))).resolves.toBe("Hello world");
    await expect(readOllamaStream(new Response('{"error":"model not found"}\n'))).rejects.toThrow(/model not found/);
  });
});
