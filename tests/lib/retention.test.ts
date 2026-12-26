import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const del = () => vi.fn(async () => ({ count: 3 }));
  const upd = () => vi.fn(async () => ({ count: 2 }));
  return {
    aIMessage: { deleteMany: del() },
    aIChat: { deleteMany: del() },
    importBatch: { deleteMany: del(), updateMany: upd() },
    // financial / never-touch tables: any call at all is a failure
    trade: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    lot: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    position: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    dividend: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    portfolioSnapshot: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    exchangeRate: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    cashFlow: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    portfolio: { deleteMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: m }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import {
  maybeRunRetention,
  parseRetentionMonths,
  pruneAiChats,
  pruneImportBatches,
  resetRetentionGuard,
  retentionCutoff,
  runRetention,
} from "@/lib/retention";

const NOW = new Date("2031-12-10T10:00:00Z");

const neverTouched = [
  m.trade,
  m.lot,
  m.position,
  m.dividend,
  m.portfolioSnapshot,
  m.exchangeRate,
  m.cashFlow,
  m.portfolio,
];

beforeEach(() => {
  vi.clearAllMocks();
  m.aIMessage.deleteMany.mockResolvedValue({ count: 3 });
  m.aIChat.deleteMany.mockResolvedValue({ count: 3 });
  m.importBatch.deleteMany.mockResolvedValue({ count: 3 });
  m.importBatch.updateMany.mockResolvedValue({ count: 2 });
  resetRetentionGuard();
});

describe("parseRetentionMonths", () => {
  it("defaults to 12", () => {
    expect(parseRetentionMonths(undefined)).toBe(12);
    expect(parseRetentionMonths("")).toBe(12);
  });
  it("reads a number", () => expect(parseRetentionMonths("6")).toBe(6));
  it("0 / off disable, garbage disables rather than guessing", () => {
    expect(parseRetentionMonths("0")).toBeNull();
    expect(parseRetentionMonths("off")).toBeNull();
    expect(parseRetentionMonths("OFF")).toBeNull();
    expect(parseRetentionMonths("abc")).toBeNull();
    expect(parseRetentionMonths("-3")).toBeNull();
  });
});

describe("retentionCutoff", () => {
  it("subtracts whole months", () => {
    expect(retentionCutoff(NOW, 12).toISOString()).toBe("2030-12-10T10:00:00.000Z");
    expect(retentionCutoff(NOW, 1).toISOString()).toBe("2031-11-10T10:00:00.000Z");
  });
});

describe("pruneAiChats", () => {
  it("deletes messages older than the cut-off, then empty old chats only", async () => {
    const cutoff = retentionCutoff(NOW, 12);
    const r = await pruneAiChats(cutoff);
    expect(r).toEqual({ messages: 3, chats: 3 });
    expect(m.aIMessage.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: cutoff } } });
    expect(m.aIChat.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: cutoff }, messages: { none: {} } },
    });
    // messages are deleted before the chat check
    expect(m.aIMessage.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      m.aIChat.deleteMany.mock.invocationCallOrder[0],
    );
  });
});

describe("pruneImportBatches", () => {
  it("deletes only old failed batches; confirmed ones keep the row and lose the preview rows", async () => {
    const cutoff = retentionCutoff(NOW, 12);
    const r = await pruneImportBatches(cutoff);
    expect(r).toEqual({ failedDeleted: 3, confirmedEmptied: 2 });
    expect(m.importBatch.deleteMany).toHaveBeenCalledTimes(1);
    expect(m.importBatch.deleteMany).toHaveBeenCalledWith({
      where: { status: "failed", updatedAt: { lt: cutoff } },
    });
    expect(m.importBatch.updateMany).toHaveBeenCalledWith({
      where: { status: "confirmed", confirmedAt: { lt: cutoff }, updatedAt: { lt: cutoff } },
      data: { rows: [] },
    });
  });
  it("never targets ready / processing batches", async () => {
    await pruneImportBatches(retentionCutoff(NOW, 12));
    const where = JSON.stringify([
      m.importBatch.deleteMany.mock.calls[0][0],
      m.importBatch.updateMany.mock.calls[0][0],
    ]);
    expect(where).not.toContain("ready");
    expect(where).not.toContain("processing");
    expect(where).not.toContain("confirming");
  });
});

describe("maybeRunRetention", () => {
  it("runs with the injected months and touches no financial table", async () => {
    const res = await maybeRunRetention(NOW, "12");
    expect(res).toEqual({ messages: 3, chats: 3, batchesDeleted: 3, batchesEmptied: 2 });
    for (const t of neverTouched) {
      expect(t.deleteMany).not.toHaveBeenCalled();
      expect(t.updateMany).not.toHaveBeenCalled();
      expect(t.delete).not.toHaveBeenCalled();
    }
  });

  it("is disabled by 0 and off: no call at all", async () => {
    expect(await maybeRunRetention(NOW, "0")).toBeNull();
    expect(await maybeRunRetention(NOW, "off")).toBeNull();
    expect(m.aIMessage.deleteMany).not.toHaveBeenCalled();
    expect(m.importBatch.deleteMany).not.toHaveBeenCalled();
  });

  it("runs at most once per 24 h, again after", async () => {
    await maybeRunRetention(NOW, "12");
    expect(await maybeRunRetention(new Date(NOW.getTime() + 3600_000), "12")).toBeNull();
    expect(m.aIMessage.deleteMany).toHaveBeenCalledTimes(1);
    await maybeRunRetention(new Date(NOW.getTime() + 25 * 3600_000), "12");
    expect(m.aIMessage.deleteMany).toHaveBeenCalledTimes(2);
  });

  it("swallows a DB error", async () => {
    m.aIMessage.deleteMany.mockRejectedValueOnce(new Error("db down"));
    expect(await maybeRunRetention(NOW, "12")).toBeNull();
  });
});

describe("runRetention", () => {
  it("passes the same cut-off to every table", async () => {
    await runRetention(NOW, 6);
    const cutoff = retentionCutoff(NOW, 6);
    expect(m.aIMessage.deleteMany.mock.calls[0][0].where.createdAt.lt).toEqual(cutoff);
    expect(m.importBatch.deleteMany.mock.calls[0][0].where.updatedAt.lt).toEqual(cutoff);
  });
});
