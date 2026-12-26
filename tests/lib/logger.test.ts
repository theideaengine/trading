import { describe, it, expect, vi, beforeEach } from "vitest";
import { logger } from "@/lib/logger";

describe("logger", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("logs errors with JSON format on server", () => {
    logger.error("Test error", { code: 500 });
    expect(console.error).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(
      (console.error as ReturnType<typeof vi.fn>).mock.calls[0][0],
    );
    expect(logged.level).toBe("error");
    expect(logged.message).toBe("Test error");
    expect(logged.service).toBe("trading");
    expect(logged.meta.code).toBe(500);
    expect(logged.timestamp).toBeDefined();
  });

  it("logs warnings", () => {
    logger.warn("Test warning");
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("logs info", () => {
    logger.info("Test info");
    expect(console.log).toHaveBeenCalledTimes(1);
  });

  it("omits meta when empty", () => {
    logger.info("No meta");
    const logged = JSON.parse(
      (console.log as ReturnType<typeof vi.fn>).mock.calls[0][0],
    );
    expect(logged.meta).toBeUndefined();
  });

  it("includes service name in all logs", () => {
    logger.error("e");
    logger.info("i");
    const errorLog = JSON.parse(
      (console.error as ReturnType<typeof vi.fn>).mock.calls[0][0],
    );
    const infoLog = JSON.parse(
      (console.log as ReturnType<typeof vi.fn>).mock.calls[0][0],
    );
    expect(errorLog.service).toBe("trading");
    expect(infoLog.service).toBe("trading");
  });
});
