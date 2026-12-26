/** Room for the multipart boundaries and the small text fields next to the file. */
export const MULTIPART_SLACK_BYTES = 64 * 1024;

export type DeclaredSize = { ok: true } | { ok: false; status: 411 | 413; error: string };

/**
 * Check an upload's DECLARED size before the body is read.
 *
 * `request.formData()` buffers the whole body, so a size check on the parsed File
 * runs only after the memory is already spent. Call this first with the request's
 * `content-length` header:
 *
 * - header missing, empty or not a whole number ≥ 0 → 411 (a browser always sends it
 *   with a form upload; a chunked body of unknown length is refused, never buffered)
 * - larger than `maxFileBytes` + the multipart slack → 413
 *
 * The parsed File is still checked afterwards — a declared length is only a claim.
 */
export function checkDeclaredSize(header: string | null, maxFileBytes: number, label = "File"): DeclaredSize {
  const raw = (header ?? "").trim();
  if (!/^\d+$/.test(raw)) {
    return { ok: false, status: 411, error: "Content-Length required for an upload" };
  }
  if (Number(raw) > maxFileBytes + MULTIPART_SLACK_BYTES) {
    const mb = Math.round(maxFileBytes / (1024 * 1024));
    return { ok: false, status: 413, error: `${label} larger than ${mb} MB` };
  }
  return { ok: true };
}
