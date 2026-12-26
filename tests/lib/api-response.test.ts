import { describe, it, expect } from "vitest";
import { apiSuccess, apiError } from "@/lib/api-response";

describe("apiSuccess", () => {
  it("returns success response with data", async () => {
    const response = apiSuccess({ id: "123", name: "Test" });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toEqual({ id: "123", name: "Test" });
  });

  it("accepts custom status code", async () => {
    const response = apiSuccess({ created: true }, 201);
    expect(response.status).toBe(201);
  });

  it("handles null data", async () => {
    const response = apiSuccess(null);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data).toBeNull();
  });

  it("handles array data", async () => {
    const response = apiSuccess([1, 2, 3]);
    const body = await response.json();
    expect(body.data).toEqual([1, 2, 3]);
  });
});

describe("apiError", () => {
  it("returns error response with message", async () => {
    const response = apiError("Something went wrong");
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Something went wrong");
  });

  it("accepts custom status code", async () => {
    const response = apiError("Not Found", 404);
    expect(response.status).toBe(404);
  });

  it("includes extra fields", async () => {
    const response = apiError("Validation failed", 422, {
      fields: ["email", "password"],
    });
    const body = await response.json();

    expect(body.error).toBe("Validation failed");
    expect(body.fields).toEqual(["email", "password"]);
  });

  it("returns 401 for unauthorized", async () => {
    const response = apiError("Unauthorized", 401);
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBe("Unauthorized");
  });
});
