import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/trades/journal/entry/[id]/screenshot: the declared size is checked before the body is read.

vi.mock("@/lib/auth", () => ({ verifyAuth: vi.fn(async () => ({ userId: "u1" })) }));
const findFirst = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { journalEntry: { findFirst: (...a: unknown[]) => findFirst(...a) } } }));

import { POST } from "@/app/api/trades/journal/entry/[id]/screenshot/route";

async function upload(headers: Record<string, string>) {
  const request = new NextRequest("http://127.0.0.1:3173/api/trades/journal/entry/abc123/screenshot", {
    method: "POST",
    headers,
  });
  const formData = vi.spyOn(request, "formData");
  const res = await POST(request, { params: Promise.resolve({ id: "abc123" }) });
  return { res, formData };
}

describe("screenshot upload size", () => {
  beforeEach(() => findFirst.mockReset());

  it("refuses a request without Content-Length and reads nothing", async () => {
    const { res, formData } = await upload({});
    expect(res.status).toBe(411);
    expect(formData).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("refuses a declared size above the limit", async () => {
    const { res, formData } = await upload({ "content-length": String(3 * 1024 * 1024) });
    expect(res.status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
  });

  it("lets a declared size within the limit go on to the entry lookup", async () => {
    findFirst.mockResolvedValue(null);
    const { res } = await upload({ "content-length": "1000" });
    expect(res.status).toBe(404);
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});
