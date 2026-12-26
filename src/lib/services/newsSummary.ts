/* Optional, opt-in AI read of one headline on your own Ollama server. Says so when AI is
 * off. The free feed (news.ts) never calls it. */

import { AiOffError, activeModelLabel, generateText } from "./aiAnalyst";
import { sanitizeForPrompt } from "../sanitize";
import { logger } from "../logger";

export const SUMMARY_PROVIDERS = ["ai"] as const;
export type SummaryProvider = (typeof SUMMARY_PROVIDERS)[number];

export interface SummaryResult {
  /** "ai" = the generative call on your Ollama server. */
  provider: SummaryProvider;
  model: string;
  summary: string;
  ms: number;
  error: boolean;
}

const SYSTEM =
  "You are a markets-desk analyst. Respond in ENGLISH ONLY — never use any " +
  "other language or non-Latin characters. In 2-3 plain sentences, explain " +
  "what this headline means for a short-term momentum trader: the likely " +
  "catalyst type, which way it cuts, and what to watch. Use only the headline " +
  "given — do not invent numbers. Research/education only; never advise " +
  "buying or selling.";

function buildPrompt(headline: string, symbol: string | null): string {
  const safe = sanitizeForPrompt(headline, 500);
  const tag = symbol ? ` (ticker ${sanitizeForPrompt(symbol, 12)})` : "";
  return `Headline${tag}: "${safe}"\n\nGive the momentum read now.`;
}

export async function summarizeViaAi(
  headline: string,
  symbol: string | null,
): Promise<SummaryResult> {
  const start = Date.now();
  try {
    const summary = await generateText(buildPrompt(headline, symbol), SYSTEM, { timeoutMs: 90_000 });
    return {
      provider: "ai",
      model: activeModelLabel(),
      summary: summary.trim(),
      ms: Date.now() - start,
      error: false,
    };
  } catch (err) {
    const off = err instanceof AiOffError;
    if (!off) {
      logger.error("News summary failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return {
      provider: "ai",
      model: activeModelLabel(),
      summary: off
        ? err.message
        : "AI summary unavailable — the AI backend isn't reachable right now.",
      ms: Date.now() - start,
      error: true,
    };
  }
}

export function summarize(
  provider: SummaryProvider,
  headline: string,
  symbol: string | null,
): Promise<SummaryResult> {
  void provider;
  return summarizeViaAi(headline, symbol);
}
