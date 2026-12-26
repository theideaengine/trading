import { AiOffError, activeModelLabel, generateText } from "./aiAnalyst";
import { getCached, setCache } from "./cache";
import { sanitizeForPrompt } from "../sanitize";
import { logger } from "../logger";

// Cache successful debate scores so re-opening a ticker is instant (the debate
// is a slow 3-call run on a local model). 10-minute freshness is fine for a
// research view; errors are never cached.
const SCORE_TTL_SECONDS = 10 * 60;

export interface DebateContext {
  symbol: string;
  assetClass: "stock" | "crypto";
  name?: string;
  price?: number;
  changePercent?: number;
  rvol?: number | null;
}

export interface AIScore {
  symbol: string;
  /** 0–100, higher = more bullish on balance. */
  score: number;
  stance: "BULLISH" | "BEARISH" | "NEUTRAL";
  bull: string;
  bear: string;
  verdict: string;
  model: string;
  error?: boolean;
}

const BULL_SYSTEM =
  "You are a sharp bull-case analyst. Argue the STRONGEST realistic bullish case for the asset using current facts. You have no live web access: use only the facts in the context and well-established knowledge, and say plainly when you are unsure. Be concrete. 120 words max. This is research, not advice; never tell anyone to buy.";

const BEAR_SYSTEM =
  "You are a sharp bear-case analyst. Argue the STRONGEST realistic bearish/risk case for the asset using current facts. You have no live web access: use only the facts in the context and well-established knowledge, and say plainly when you are unsure. Be concrete. 120 words max. This is research, not advice; never tell anyone to sell.";

const ADJUDICATOR_SYSTEM = `You are a neutral adjudicator. You are given a bull case and a bear case for an asset. Weigh them and return a calibrated verdict.
Respond EXACTLY in this format and nothing else:
SCORE: <integer 0-100, where 0 = strongly bearish, 50 = balanced, 100 = strongly bullish>
STANCE: <BULLISH|BEARISH|NEUTRAL>
VERDICT: <2-3 sentence reconciliation explaining the score>
This is research only — never a buy/sell recommendation.`;

function contextBlock(ctx: DebateContext): string {
  const lines = [`Symbol: ${ctx.symbol} (${ctx.assetClass})`];
  if (ctx.name) lines.push(`Name: ${ctx.name}`);
  if (ctx.price !== undefined) lines.push(`Price: ${ctx.price}`);
  if (ctx.changePercent !== undefined)
    lines.push(`Move: ${ctx.changePercent.toFixed(2)}%`);
  if (ctx.rvol !== undefined && ctx.rvol !== null)
    lines.push(`Relative volume: ${ctx.rvol.toFixed(1)}x`);
  return lines.join("\n");
}

import { z } from "zod";

// The adjudicator answers in prose with SCORE / STANCE / VERDICT lines; what we keep is
// validated through this shape — a stray score outside 0-100 or an unknown
// stance never reaches the page.
const Adjudication = z.object({
  score: z.number().int().min(0).max(100),
  stance: z.enum(["BULLISH", "BEARISH", "NEUTRAL"]),
  verdict: z.string().min(1),
});

function parseAdjudication(text: string): {
  score: number;
  stance: AIScore["stance"];
  verdict: string;
} {
  const scoreMatch = text.match(/SCORE:\s*(\d{1,3})/i);
  const stanceMatch = text.match(/STANCE:\s*(BULLISH|BEARISH|NEUTRAL)/i);
  const verdictMatch = text.match(/VERDICT:\s*([\s\S]+)/i);

  let score = scoreMatch ? parseInt(scoreMatch[1], 10) : 50;
  if (!isFinite(score)) score = 50;
  score = Math.min(100, Math.max(0, score));

  const stance = (stanceMatch?.[1]?.toUpperCase() as AIScore["stance"]) ??
    (score >= 60 ? "BULLISH" : score <= 40 ? "BEARISH" : "NEUTRAL");

  const verdict = verdictMatch
    ? verdictMatch[1].trim()
    : text.trim().slice(0, 400);

  return Adjudication.parse({ score, stance, verdict });
}

/**
 * Run the bull → bear → adjudicator debate for one asset. Bull and bear run
 * concurrently; the adjudicator reconciles. Returns a graceful error object
 * (not a throw) when AI is off or unreachable.
 */
export async function scoreAsset(ctx: DebateContext): Promise<AIScore> {
  const cacheKey = `ai:score:${ctx.assetClass}:${ctx.symbol.toUpperCase()}`;
  const cached = await getCached<AIScore>(cacheKey);
  if (cached) return cached;

  const safeSymbol = sanitizeForPrompt(ctx.symbol, 20);
  const block = sanitizeForPrompt(contextBlock(ctx), 600);
  const subject =
    ctx.assetClass === "crypto"
      ? `the cryptocurrency ${safeSymbol}`
      : `the stock ${safeSymbol}`;

  try {
    // Bull and bear run one after the other (a local model serves one request at a time),
    // then the adjudicator reconciles. No live web research: the model only sees the context.
    const bull = await generateText(
      `Make the bull case for ${subject}.\n\nContext:\n${block}`,
      BULL_SYSTEM,
    );
    const bear = await generateText(
      `Make the bear case for ${subject}.\n\nContext:\n${block}`,
      BEAR_SYSTEM,
    );

    const adjudication = await generateText(
      `Asset: ${subject}\n\nContext:\n${block}\n\n--- BULL CASE ---\n${sanitizeForPrompt(
        bull,
        2000,
      )}\n\n--- BEAR CASE ---\n${sanitizeForPrompt(bear, 2000)}\n\nReturn your verdict.`,
      ADJUDICATOR_SYSTEM,
    );

    const { score, stance, verdict } = parseAdjudication(adjudication);
    const result: AIScore = {
      symbol: ctx.symbol,
      score,
      stance,
      bull: bull.trim(),
      bear: bear.trim(),
      verdict,
      model: activeModelLabel(),
    };
    await setCache(cacheKey, result, SCORE_TTL_SECONDS);
    return result;
  } catch (error) {
    const off = error instanceof AiOffError;
    const msg = error instanceof Error ? error.message : String(error);
    if (!off) logger.warn("AI debate scoring failed", { symbol: ctx.symbol, error: msg });
    return {
      symbol: ctx.symbol,
      score: 50,
      stance: "NEUTRAL",
      bull: "",
      bear: "",
      verdict: off
        ? msg
        : "AI scoring is unavailable — the AI backend (Ollama) isn't reachable right now.",
      model: off ? "off" : "error",
      error: true,
    };
  }
}
