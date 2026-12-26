/** Upload sniffing by magic bytes — the declared Content-Type and file name
 * are never trusted. Pure. */

export type ImageKind = { ext: "png" | "jpg" | "webp"; mime: "image/png" | "image/jpeg" | "image/webp" };

export const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

export function detectImage(buf: Uint8Array): ImageKind | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a)
    return { ext: "png", mime: "image/png" };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && // RIFF
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50 // WEBP
  )
    return { ext: "webp", mime: "image/webp" };
  return null;
}

/** A PDF starts with "%PDF-". */
export function isPdf(buf: Uint8Array): boolean {
  return buf.length >= 5 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d;
}

const MIME_BY_EXT: Record<string, ImageKind["mime"]> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

/** Stored file name = `<entryId>.<ext>`; anything else is refused on read. */
export function storedName(entryId: string, ext: ImageKind["ext"]): string {
  return `${entryId}.${ext}`;
}

export function mimeForStored(name: string): ImageKind["mime"] | null {
  const m = /^[A-Za-z0-9_-]{1,64}\.(png|jpg|webp)$/.exec(name);
  return m ? MIME_BY_EXT[m[1]] : null;
}
