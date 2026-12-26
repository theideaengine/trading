import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { MULTIPART_SLACK_BYTES, checkDeclaredSize } from "@/lib/uploadSize";

// Uploads are refused on the DECLARED size before the body is buffered: 411 without a usable Content-Length, 413 over the limit.
// Part 1 = the pure check, part 2 = the PDF-import route never reaches formData().

const MAX = 10 * 1024 * 1024;

describe("checkDeclaredSize", () => {
  it("411 when the header is missing, empty or not a whole number", () => {
    for (const h of [null, "", "  ", "abc", "-5", "1.5", "12abc", "1e3"]) {
      expect(checkDeclaredSize(h, MAX), String(h)).toMatchObject({ ok: false, status: 411 });
    }
  });

  it("413 above the limit plus the multipart slack, with the limit in the message", () => {
    const res = checkDeclaredSize(String(MAX + MULTIPART_SLACK_BYTES + 1), MAX, "PDF");
    expect(res).toEqual({ ok: false, status: 413, error: "PDF larger than 10 MB" });
  });

  it("passes up to the limit plus the slack (boundaries and small fields)", () => {
    expect(checkDeclaredSize("0", MAX)).toEqual({ ok: true });
    expect(checkDeclaredSize(String(MAX), MAX)).toEqual({ ok: true });
    expect(checkDeclaredSize(String(MAX + MULTIPART_SLACK_BYTES), MAX)).toEqual({ ok: true });
    expect(checkDeclaredSize(" 2048 ", MAX)).toEqual({ ok: true });
  });
});

const verifyAuth = vi.fn();
vi.mock("@/lib/auth", () => ({ verifyAuth: () => verifyAuth() }));
vi.mock("@/lib/services/aiAnalyst", () => ({ generateJsonViaOllama: vi.fn() }));
const findFirst = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    portfolio: { findFirst: (...a: unknown[]) => findFirst(...a) },
    importBatch: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));

const URL_ = "http://127.0.0.1:3173/api/portfolio/pdf-import";

describe("POST /api/portfolio/pdf-import — declared size gate", () => {
  let POST: (r: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    verifyAuth.mockReset().mockResolvedValue({ userId: "u1" });
    findFirst.mockReset();
    ({ POST } = await import("@/app/api/portfolio/pdf-import/route"));
  });

  it("answers 411 without Content-Length and never reads the body", async () => {
    const req = new NextRequest(URL_, { method: "POST" });
    const formData = vi.spyOn(req, "formData");
    const res = await POST(req);
    expect(res.status).toBe(411);
    expect(formData).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("answers 413 on a declared size over 10 MB and never reads the body", async () => {
    const req = new NextRequest(URL_, { method: "POST", headers: { "content-length": String(50 * 1024 * 1024) } });
    const formData = vi.spyOn(req, "formData");
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe("PDF larger than 10 MB");
    expect(formData).not.toHaveBeenCalled();
  });

  it("still asks for a session first", async () => {
    verifyAuth.mockRejectedValue(new Error("Unauthorized"));
    const res = await POST(new NextRequest(URL_, { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it("lets a normally sized upload through to the usual validation", async () => {
    const fd = new FormData();
    fd.set("portfolioId", "p1");
    const req = new NextRequest(URL_, { method: "POST", body: fd, headers: { "content-length": "300" } });
    const res = await POST(req);
    // past the gate: the form was parsed and the missing file is what is reported
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("No file uploaded");
  });
});
