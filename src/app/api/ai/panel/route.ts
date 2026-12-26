import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { createRateLimiter, rateLimitResponse } from "@/lib/rateLimit";
import { personaPanelSchema, PERSONAS } from "@/lib/validation/schemas";
import { analyzeWithOllama, fetchStockContext } from "@/lib/services/aiAnalyst";
import {
  getPersonaPrompt,
  PERSONA_META,
  type Persona,
} from "@/lib/services/personas";
import { routeLogger as logger } from "@/lib/routeLogger";

// The panel fans out to 5 LLM calls, so it gets a tighter limit than the
// 20/min single-chat limiter.
const panelRateLimit = createRateLimiter({
  maxRequests: 5,
  windowMs: 60 * 1000,
  keyPrefix: "rl:ai:panel",
});

// POST { ticker } -> 5 investor-persona analyses of the ticker.
export async function POST(request: NextRequest) {
  try {
    const rl = await panelRateLimit(request);
    if (!rl.success) {
      return rateLimitResponse(rl, "Panel limit exceeded. Please wait.");
    }

    await verifyAuth();

    const body = await request.json();
    const { ticker } = personaPanelSchema.parse(body);
    const upper = ticker.toUpperCase();

    const context = await fetchStockContext(upper);

    const personas = PERSONAS as readonly Persona[];
    const results = await Promise.all(
      personas.map(async (persona) => {
        const analysis = await analyzeWithOllama({
          message: `Analyze ${upper} from your investing perspective.`,
          ticker: upper,
          context,
          system: getPersonaPrompt(persona),
        });
        return {
          persona,
          name: PERSONA_META[persona].name,
          lens: PERSONA_META[persona].lens,
          content: analysis.content,
          model: analysis.model,
          error: analysis.error || false,
        };
      }),
    );

    return apiSuccess({ ticker: upper, panel: results });
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    logger.error("Persona panel error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to run persona panel", 500);
  }
}
