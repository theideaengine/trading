import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isSafeId } from "@/lib/validation/schemas";
import {
  detectImage,
  MAX_SCREENSHOT_BYTES,
  mimeForStored,
  storedName,
} from "@/lib/services/imageUpload";
import { routeLogger as logger } from "@/lib/routeLogger";
import { checkDeclaredSize } from "@/lib/uploadSize";
import { journalDir } from "@/lib/journalDir";

/* POST|GET /api/trades/journal/entry/[id]/screenshot — one chart screenshot per
 * journal entry. Stored on the named volume (JOURNAL_DIR, /app/data/journal in
 * the container), never under public/: screenshots can show account ids.
 * PNG/JPEG/WebP only, sniffed by magic bytes, ≤ 2 MB. */

async function ownedEntry(id: string, userId: string) {
  return prisma.journalEntry.findFirst({
    where: { id, userId },
    select: { id: true, screenshot: true },
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { id } = await params;
  if (!isSafeId(id)) return apiError("Invalid id", 400);

  // Declared size first — formData() buffers the whole body. A missing Content-Length is refused.
  const declared = checkDeclaredSize(request.headers.get("content-length"), MAX_SCREENSHOT_BYTES, "Screenshot");
  if (!declared.ok) return apiError(declared.error, declared.status);

  const entry = await ownedEntry(id, userId);
  if (!entry) return apiError("Journal entry not found", 404);

  let file: File | null = null;
  try {
    const form = await request.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
  } catch {
    return apiError("Expected multipart form data with a 'file' field", 400);
  }
  if (!file) return apiError("No file", 400);
  if (file.size > MAX_SCREENSHOT_BYTES) return apiError("Screenshot too large (max 2 MB)", 413);

  const buf = new Uint8Array(await file.arrayBuffer());
  const kind = detectImage(buf);
  if (!kind) return apiError("Only PNG, JPEG or WebP images", 415);

  const dir = journalDir();
  const name = storedName(entry.id, kind.ext);
  try {
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `${name}.tmp`);
    await fs.writeFile(tmp, buf);
    await fs.rename(tmp, path.join(dir, name));
    if (entry.screenshot && entry.screenshot !== name && mimeForStored(entry.screenshot)) {
      await fs.rm(path.join(dir, entry.screenshot), { force: true });
    }
    await prisma.journalEntry.update({ where: { id: entry.id }, data: { screenshot: name } });
  } catch (err) {
    logger.error("Journal screenshot save failed", {
      entryId: entry.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Could not store the screenshot", 500);
  }
  return apiSuccess({ ok: true });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { id } = await params;
  if (!isSafeId(id)) return apiError("Invalid id", 400);

  const entry = await ownedEntry(id, userId);
  const mime = entry?.screenshot ? mimeForStored(entry.screenshot) : null;
  if (!entry?.screenshot || !mime) return apiError("No screenshot", 404);
  try {
    const data = await fs.readFile(path.join(journalDir(), entry.screenshot));
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return apiError("No screenshot", 404);
  }
}
