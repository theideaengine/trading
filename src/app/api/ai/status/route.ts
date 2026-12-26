import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { aiEnabled } from "@/lib/services/aiAnalyst";

const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://host.docker.internal:11434";
const LLM_PROVIDER = (process.env.LLM_PROVIDER || "off").toLowerCase();

async function probe(url: string, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * GET /api/ai/status — is AI switched on, and does the Ollama server answer.
 * `enabled` = LLM_PROVIDER=ollama and OLLAMA_MODEL is set. `ready` = enabled and reachable.
 */
export async function GET() {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  const enabled = aiEnabled();
  const ollama = enabled ? await probe(`${OLLAMA_HOST}/api/tags`, 2500) : false;
  return apiSuccess({ provider: LLM_PROVIDER, enabled, ollama, ready: enabled && ollama });
}
