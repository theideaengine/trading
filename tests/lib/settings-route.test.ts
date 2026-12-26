import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// GET and PUT /api/settings: the base currency of the signed-in user.

const verifyAuth = vi.fn();
vi.mock("@/lib/auth", () => ({ verifyAuth: (...a: unknown[]) => verifyAuth(...a) }));
const getBaseCurrency = vi.fn();
const changeBaseCurrency = vi.fn();
class FakeRateError extends Error {}
vi.mock("@/lib/services/baseCurrency", () => ({
  getBaseCurrency: (...a: unknown[]) => getBaseCurrency(...a),
  changeBaseCurrency: (...a: unknown[]) => changeBaseCurrency(...a),
  RateUnavailableError: FakeRateError,
}));

const put = (body: unknown) =>
  new NextRequest("http://127.0.0.1:3173/api/settings", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("/api/settings", () => {
  let GET: () => Promise<Response>;
  let PUT: (r: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    verifyAuth.mockReset().mockResolvedValue({ userId: "u1" });
    getBaseCurrency.mockReset().mockResolvedValue("EUR");
    changeBaseCurrency.mockReset().mockResolvedValue({ from: "EUR", to: "USD", rate: 1.1 });
    ({ GET, PUT } = await import("@/app/api/settings/route"));
  });

  it("answers 401 without a session", async () => {
    verifyAuth.mockRejectedValue(new Error("Unauthorized"));
    expect((await GET()).status).toBe(401);
    expect((await PUT(put({ baseCurrency: "USD" }))).status).toBe(401);
    expect(changeBaseCurrency).not.toHaveBeenCalled();
  });

  it("returns the base currency", async () => {
    const res = await GET();
    expect((await res.json()).data).toEqual({ baseCurrency: "EUR" });
    expect(getBaseCurrency).toHaveBeenCalledWith("u1");
  });

  it("changes it for the signed-in user", async () => {
    const res = await PUT(put({ baseCurrency: "USD" }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ baseCurrency: "USD", previous: "EUR", rate: 1.1 });
    expect(changeBaseCurrency).toHaveBeenCalledWith("u1", "USD");
  });

  it("refuses a currency the app does not support", async () => {
    const res = await PUT(put({ baseCurrency: "XYZ" }));
    expect(res.status).toBe(400);
    expect(changeBaseCurrency).not.toHaveBeenCalled();
  });

  it("refuses text that is not JSON", async () => {
    expect((await PUT(put("not json"))).status).toBe(400);
  });

  it("answers 503 when no exchange rate is available", async () => {
    changeBaseCurrency.mockRejectedValue(new FakeRateError("No exchange rate from EUR to USD right now. Try again in a minute."));
    const res = await PUT(put({ baseCurrency: "USD" }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/exchange rate/);
  });
});
