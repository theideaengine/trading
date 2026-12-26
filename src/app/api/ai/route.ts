import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { aiChatRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { aiChatSchema } from "@/lib/validation/schemas";
import { analyzeWithOllama, fetchStockContext } from "@/lib/services/aiAnalyst";
import { getPersonaPrompt, type Persona } from "@/lib/services/personas";
import { z } from "zod";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  // Rate-limit by userId (not IP) so users behind one NAT don't share a bucket.
  const rateLimitResult = await aiChatRateLimit(request, userId);
  if (!rateLimitResult.success) {
    return rateLimitResponse(
      rateLimitResult,
      "AI query limit exceeded. Please wait.",
    );
  }

  try {
    const body = await request.json();
    const parsed = aiChatSchema.parse(body);
    const message = parsed.message;
    const chatId = parsed.chatId ?? undefined;
    const ticker = parsed.ticker ?? undefined;
    const persona = (parsed.persona ?? undefined) as Persona | undefined;

    // Get or create chat
    let chat;
    if (chatId) {
      chat = await prisma.aIChat.findFirst({ where: { id: chatId, userId } });
      if (!chat) return apiError("Chat not found", 404);
    } else {
      chat = await prisma.aIChat.create({
        data: {
          userId,
          title: ticker ? `Analysis: ${ticker}` : message.slice(0, 50),
        },
      });
    }

    // Save user message
    await prisma.aIMessage.create({
      data: { chatId: chat.id, role: "user", content: message, ticker },
    });

    // Build context if ticker provided
    let context = "";
    if (ticker) {
      context = await fetchStockContext(ticker);
    }

    // Get AI analysis (optionally through an investor persona)
    const analysis = await analyzeWithOllama({
      message,
      ticker,
      context,
      system: persona ? getPersonaPrompt(persona) : undefined,
    });

    // Save assistant message
    await prisma.aIMessage.create({
      data: {
        chatId: chat.id,
        role: "assistant",
        content: analysis.content,
        ticker,
        persona,
      },
    });

    return apiSuccess({
      chatId: chat.id,
      response: analysis.content,
      model: analysis.model,
      error: analysis.error || false,
    });
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("AI analysis error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("AI analysis failed", 500);
  }
}

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const chats = await prisma.aIChat.findMany({
      where: { userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return apiSuccess(chats);
  } catch (error) {
    logger.error("AI chats fetch failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to load chats", 500);
  }
}
