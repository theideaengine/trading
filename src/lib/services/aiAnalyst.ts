import { logger } from "../logger";
import { sanitizeForPrompt } from "../sanitize";
import { getQuote } from "./yahooFinance";
import {
  getProfile,
  getRatios,
  getIncomeStatement,
  getDCFValue,
} from "./fmp";

// Optional AI. LLM_PROVIDER=off (the default) switches every AI feature off; the pages say so.
// LLM_PROVIDER=ollama sends plain text completions to an Ollama server you run yourself
// (OLLAMA_HOST, OLLAMA_MODEL). Nothing is sent anywhere else.
const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://host.docker.internal:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "";
const LLM_PROVIDER = (process.env.LLM_PROVIDER || "off").toLowerCase();

/** Thrown when an AI feature is used while AI is off or not fully set up. The message is safe to show. */
export class AiOffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiOffError";
  }
}

export const AI_OFF_MESSAGE =
  "AI is switched off. To use it, install Ollama on this computer, pull a model, and set LLM_PROVIDER=ollama and OLLAMA_MODEL in the .env file (see the README).";

/** True when LLM_PROVIDER=ollama and a model name is set. */
export function aiEnabled(): boolean {
  return LLM_PROVIDER === "ollama" && OLLAMA_MODEL.trim() !== "";
}

function assertAiEnabled(): void {
  if (LLM_PROVIDER !== "ollama") throw new AiOffError(AI_OFF_MESSAGE);
  if (!OLLAMA_MODEL.trim()) {
    throw new AiOffError("AI is on but no model is set. Put OLLAMA_MODEL=<model name> in the .env file.");
  }
}

/** Plain text completion on your Ollama server. */
export async function generateText(
  prompt: string,
  system?: string,
  options: { timeoutMs?: number } = {},
): Promise<string> {
  assertAiEnabled();
  return generateViaOllama(prompt, system, Math.max(options.timeoutMs ?? 0, LOCAL_TIMEOUT_MS));
}

const LOCAL_TIMEOUT_MS = 600_000;
const LOCAL_FORMAT_RULE = "Format: plain text or Markdown only. Never LaTeX or math notation ($...$, \\rightarrow); write arrows as →.";

/** Label for the model that answers. */
export function activeModelLabel(): string {
  return aiEnabled() ? OLLAMA_MODEL : "off";
}

/** Plain completion on Ollama. Big local models are slow — default 10 min. */
async function generateViaOllama(
  prompt: string,
  system?: string,
  timeoutMs = LOCAL_TIMEOUT_MS,
): Promise<string> {
  if (isCircuitOpen()) {
    throw new Error("AI backend temporarily unavailable (circuit open after repeated failures)");
  }
  let res: Response;
  try {
    res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      // Streamed on purpose: Node's fetch (undici) drops a request after 300 s without
      // response headers, and a non-streamed answer only sends headers when it is done —
      // so LOCAL_TIMEOUT_MS could never pass 5 min. Streaming sends headers at once.
      stream: true,
      // Models that think by default: the callers want the answer only
      think: false,
      options: { temperature: 0.3, num_ctx: 16384 },
      messages: [
        // Some models write arrows as LaTeX ($\rightarrow$), which the Markdown views print raw.
        { role: "system", content: [system, LOCAL_FORMAT_RULE].filter(Boolean).join("\n\n") },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    // Unreachable / timed out — the likeliest local failures, so they must count for the breaker.
    recordFailure();
    throw error;
  }
  if (!res.ok) {
    recordFailure();
    throw new Error(`Ollama error: ${res.status} ${res.statusText}`);
  }
  let content: string;
  try {
    content = await readOllamaStream(res);
  } catch (error) {
    recordFailure();
    throw error;
  }
  if (!content.trim()) {
    recordFailure();
    throw new Error("Ollama returned an empty response");
  }
  recordSuccess();
  return content;
}

/** Structured extraction on Ollama: temperature 0, the answer is
 * constrained by a JSON schema (`format`). Always local,
 * so statement text stays on the machine. Streamed for the same undici
 * 300 s reason as generateViaOllama. Returns the raw JSON text. */
export async function generateJsonViaOllama(
  prompt: string,
  system: string,
  schema: object,
  timeoutMs = LOCAL_TIMEOUT_MS,
): Promise<string> {
  assertAiEnabled();
  if (isCircuitOpen()) {
    throw new Error("AI backend temporarily unavailable (circuit open after repeated failures)");
  }
  let res: Response;
  try {
    res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: true,
        think: false,
        format: schema,
        options: { temperature: 0, num_ctx: 16384 },
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    recordFailure();
    throw error;
  }
  if (!res.ok) {
    recordFailure();
    throw new Error(`Ollama error: ${res.status} ${res.statusText}`);
  }
  let content: string;
  try {
    content = await readOllamaStream(res);
  } catch (error) {
    recordFailure();
    throw error;
  }
  recordSuccess();
  return content;
}

type OllamaChatChunk = { message?: { content?: string }; error?: string; done?: boolean };

/** Joins Ollama's streamed /api/chat NDJSON (one JSON object per line) into the full answer. */
export async function readOllamaStream(res: Response): Promise<string> {
  if (!res.body) throw new Error("Ollama returned no body");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let text = "";
  const take = (line: string) => {
    if (!line.trim()) return;
    const chunk = JSON.parse(line) as OllamaChatChunk;
    if (chunk.error) throw new Error(`Ollama error: ${chunk.error}`);
    text += chunk.message?.content ?? "";
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      take(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
  }
  take(buffer);
  return text;
}

// Circuit breaker state (module-level, shared across all calls)
let consecutiveFailures = 0;
let circuitOpenUntil: number | null = null;
const FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 5 * 60 * 1000;

function isCircuitOpen(): boolean {
  if (circuitOpenUntil === null) return false;
  if (Date.now() < circuitOpenUntil) return true;
  // Half-open: timeout elapsed, reset and allow retry
  circuitOpenUntil = null;
  consecutiveFailures = 0;
  return false;
}

function recordSuccess(): void {
  consecutiveFailures = 0;
}

function recordFailure(): void {
  consecutiveFailures++;
  if (consecutiveFailures >= FAILURE_THRESHOLD) {
    circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
    logger.warn("AI circuit breaker OPEN — too many failures", {
      failures: consecutiveFailures,
      reopenIn: `${CIRCUIT_OPEN_MS / 1000}s`,
    });
  }
}

const SYSTEM_PROMPT = `You are a stock research assistant. You provide clear, data-driven analysis of stocks and markets for research and education.

Your analysis should cover:
- Fundamental analysis (revenue, earnings, margins, growth rates)
- Valuation metrics (P/E, P/B, DCF, PEG ratio)
- Competitive positioning and moat analysis
- Key risks and catalysts
- Overall assessment (bullish/bearish/neutral)

Always be balanced and mention both bull and bear cases. Never give specific buy/sell recommendations.
Format your response with clear sections using markdown headers.
Keep responses concise but thorough (300-500 words).`;

export interface AIAnalysisRequest {
  message: string;
  ticker?: string;
  context?: string;
  /** Optional system-prompt override (e.g. an investor persona). */
  system?: string;
}

export interface AIAnalysisResponse {
  content: string;
  model: string;
  error?: boolean;
}

export async function analyzeWithOllama(
  request: AIAnalysisRequest,
): Promise<AIAnalysisResponse> {
  if (isCircuitOpen()) {
    return {
      content:
        "AI analysis is temporarily unavailable. Too many recent failures — service will retry automatically in a few minutes.",
      model: "fallback",
      error: true,
    };
  }

  const safeMessage = sanitizeForPrompt(request.message, 5000);
  const safeTicker = request.ticker
    ? sanitizeForPrompt(request.ticker, 20)
    : null;
  const safeContext = request.context
    ? sanitizeForPrompt(request.context, 3000)
    : null;

  const prompt = safeTicker
    ? `${safeMessage}\n\nStock: ${safeTicker}\n${safeContext ? `\nContext data:\n${safeContext}` : ""}`
    : safeMessage;

  const systemPrompt = request.system
    ? sanitizeForPrompt(request.system, 4000)
    : SYSTEM_PROMPT;

  try {
    const content = await generateText(prompt, systemPrompt);
    return {
      content: content.trim() ? content : "No response generated.",
      model: activeModelLabel(),
    };
  } catch (error) {
    if (error instanceof AiOffError) {
      return { content: error.message, model: "off", error: true };
    }
    // Log the real error (may contain host/token details) but NEVER render
    // it to the user — return a generic, safe message.
    logger.error("AI analysis error", {
      provider: LLM_PROVIDER,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      content:
        "AI analysis is temporarily unavailable. The AI backend isn't reachable right now — please try again shortly.",
      model: "fallback",
      error: true,
    };
  }
}

export function buildStockContext(stockData: {
  companyName?: string;
  price?: number;
  marketCap?: number;
  peRatio?: number | null;
  dividendYield?: number | null;
  sector?: string;
  industry?: string;
  revenue?: number;
  netIncome?: number;
  grossMargin?: number;
  netMargin?: number;
  debtEquity?: number;
  roe?: number;
  dcfValue?: number | null;
}): string {
  const lines: string[] = [];
  if (stockData.companyName) lines.push(`Company: ${stockData.companyName}`);
  if (stockData.price) lines.push(`Price: $${stockData.price.toFixed(2)}`);
  if (stockData.marketCap)
    lines.push(`Market Cap: $${(stockData.marketCap / 1e9).toFixed(1)}B`);
  if (stockData.peRatio)
    lines.push(`P/E Ratio: ${stockData.peRatio.toFixed(1)}`);
  if (stockData.dividendYield)
    lines.push(
      `Dividend Yield: ${(stockData.dividendYield * 100).toFixed(2)}%`,
    );
  if (stockData.sector) lines.push(`Sector: ${stockData.sector}`);
  if (stockData.industry) lines.push(`Industry: ${stockData.industry}`);
  if (stockData.revenue)
    lines.push(`Revenue: $${(stockData.revenue / 1e9).toFixed(1)}B`);
  if (stockData.netIncome)
    lines.push(`Net Income: $${(stockData.netIncome / 1e9).toFixed(1)}B`);
  if (stockData.grossMargin)
    lines.push(`Gross Margin: ${(stockData.grossMargin * 100).toFixed(1)}%`);
  if (stockData.netMargin)
    lines.push(`Net Margin: ${(stockData.netMargin * 100).toFixed(1)}%`);
  if (stockData.debtEquity)
    lines.push(`Debt/Equity: ${stockData.debtEquity.toFixed(2)}`);
  if (stockData.roe) lines.push(`ROE: ${(stockData.roe * 100).toFixed(1)}%`);
  if (stockData.dcfValue)
    lines.push(`DCF Fair Value: $${stockData.dcfValue.toFixed(2)}`);
  return lines.join("\n");
}

/**
 * Fetch and assemble the standard stock-context block for a ticker
 * (quote + profile + ratios + latest income statement + FMP DCF).
 * Shared by the AI chat and persona-panel routes.
 */
export async function fetchStockContext(ticker: string): Promise<string> {
  const upper = ticker.toUpperCase();
  const [quote, profile, ratios, income, dcf] = await Promise.all([
    getQuote(upper),
    getProfile(upper),
    getRatios(upper, 1),
    getIncomeStatement(upper, 1),
    getDCFValue(upper),
  ]);

  return buildStockContext({
    companyName: profile?.companyName,
    price: quote?.price,
    marketCap: quote?.marketCap,
    peRatio: quote?.peRatio,
    dividendYield: quote?.dividendYield,
    sector: profile?.sector,
    industry: profile?.industry,
    revenue: income[0]?.revenue,
    netIncome: income[0]?.netIncome,
    grossMargin: ratios[0]?.grossProfitMargin,
    netMargin: ratios[0]?.netProfitMargin,
    debtEquity: ratios[0]?.debtEquityRatio,
    roe: ratios[0]?.returnOnEquity,
    dcfValue: dcf,
  });
}
