import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  getInsiders,
  isUsSymbol,
  parseForm4,
  pickForm4Filings,
  rawXmlName,
  summarizeInsiders,
  xmlValue,
  type InsiderTransaction,
} from "@/lib/services/secForm4";
import { mapHolders } from "@/lib/services/yahooFinance";

// The Redis cache behind getInsiders, as a Map with spies (the setup file gives
// the real module no Redis, so this is the only cache layer in the test).
const cache = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
}));
vi.mock("@/lib/services/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/cache")>();
  return {
    ...actual,
    getCached: async (key: string) => {
      cache.get(key);
      return cache.store.has(key) ? cache.store.get(key) : null;
    },
    setCache: async (key: string, data: unknown, ttl: number) => {
      cache.set(key, data, ttl);
      cache.store.set(key, data);
    },
    deleteCache: async (key: string) => {
      cache.del(key);
      cache.store.delete(key);
    },
  };
});

// Synthetic fixture — invented issuer and person, real Form 4 schema (X0508).
const xml = readFileSync(path.join(__dirname, "..", "fixtures", "form4-sample.xml"), "utf8");

describe("parseForm4", () => {
  const rows = parseForm4(xml, { filingDate: "2026-08-14", accession: "0000000002-26-000001" });

  it("reads non-derivative and derivative rows", () => {
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.derivative)).toHaveLength(1);
  });

  it("maps owner, role (entity-decoded), code, amounts and value", () => {
    const sale = rows[0];
    expect(sale.owner).toBe("Doe Jane");
    expect(sale.role).toBe("Director, Chair & CEO");
    expect(sale.code).toBe("S");
    expect(sale.date).toBe("2026-08-12");
    expect(sale.shares).toBe(1500); // "1,500"
    expect(sale.price).toBe(150.25);
    expect(sale.value).toBe(225375);
    expect(sale.sharesAfter).toBe(98500);
    expect(sale.acquiredDisposed).toBe("D");
    expect(sale.directIndirect).toBe("D");
    expect(sale.filingDate).toBe("2026-08-14");
  });

  it("flags a 10b5-1 plan from a referenced footnote only", () => {
    expect(rows[0].plan10b51).toBe(true);
    expect(rows[1].plan10b51).toBe(false);
  });

  it("missing price → null price and null value; indirect ownership kept", () => {
    const tax = rows[1];
    expect(tax.code).toBe("F");
    expect(tax.price).toBeNull();
    expect(tax.value).toBeNull();
    expect(tax.directIndirect).toBe("I");
  });

  it("a zero exercise price on the derivative row reads as no price", () => {
    const opt = rows[2];
    expect(opt.code).toBe("M");
    expect(opt.security).toBe("Stock Option (right to buy)");
    expect(opt.price).toBeNull();
  });

  it("document-level 10b5-1 checkbox marks every row", () => {
    const withBox = xml.replace("<aff10b5One>0</aff10b5One>", "<aff10b5One>true</aff10b5One>");
    expect(parseForm4(withBox).every((r) => r.plan10b51)).toBe(true);
  });

  it("not an ownership document → []", () => {
    expect(parseForm4("<html>blocked</html>")).toEqual([]);
    expect(parseForm4("")).toEqual([]);
  });

  it("joins multiple reporting owners", () => {
    const two = xml.replace(
      "</reportingOwner>",
      "</reportingOwner><reportingOwner><reportingOwnerId><rptOwnerName>Fund LP</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isTenPercentOwner>1</isTenPercentOwner></reportingOwnerRelationship></reportingOwner>",
    );
    const r = parseForm4(two)[0];
    expect(r.owner).toBe("Doe Jane / Fund LP");
    expect(r.role).toBe("Director, Chair & CEO / 10% owner");
  });
});

describe("xmlValue", () => {
  it("reads <value> children, plain text, and returns null for empty", () => {
    expect(xmlValue("<a><value> x </value></a>", "a")).toBe("x");
    expect(xmlValue("<a>plain</a>", "a")).toBe("plain");
    expect(xmlValue("<a><footnoteId id=\"F1\"/></a>", "a")).toBeNull();
    expect(xmlValue("<b>1</b>", "a")).toBeNull();
  });
});

describe("pickForm4Filings / rawXmlName", () => {
  it("keeps original Form 4s only, newest first, capped", () => {
    const f = pickForm4Filings(
      {
        form: ["4", "8-K", "4/A", "4", "4"],
        accessionNumber: ["a1", "a2", "a3", "a4", "a5"],
        filingDate: ["2026-08-01", "2026-08-02", "2026-08-03", "2026-09-01", "2026-07-01"],
        primaryDocument: ["xslF345X05/x.xml", "k.htm", "y.xml", "z.xml", "w.xml"],
      },
      2,
    );
    expect(f.map((x) => x.accession)).toEqual(["a4", "a1"]);
  });

  it("strips the XSL folder; non-xml needs the index", () => {
    expect(rawXmlName("xslF345X05/wk-form4_1.xml")).toBe("wk-form4_1.xml");
    expect(rawXmlName("doc4.xml")).toBe("doc4.xml");
    expect(rawXmlName("primary_doc.html")).toBeNull();
    expect(rawXmlName("")).toBeNull();
  });
});

describe("summarizeInsiders", () => {
  const tx = (over: Partial<InsiderTransaction>): InsiderTransaction => ({
    filingDate: null,
    accession: null,
    owner: "X",
    role: "",
    security: "Common",
    date: "2026-09-01",
    code: "P",
    acquiredDisposed: "A",
    shares: 100,
    price: 10,
    value: 1000,
    sharesAfter: null,
    directIndirect: "D",
    derivative: false,
    plan10b51: false,
    ...over,
  });

  it("nets open-market P/S inside the window only", () => {
    const s = summarizeInsiders(
      [
        tx({}),
        tx({ code: "S", acquiredDisposed: "D", shares: 300, value: 4500 }),
        tx({ code: "F", value: 99999 }), // tax withholding — not a decision
        tx({ code: "P", derivative: true, value: 5000 }),
        tx({ date: "2026-01-01", value: 7777 }), // outside 90 d
        tx({ date: null }),
      ],
      new Date("2026-10-19T00:00:00Z"),
    );
    expect(s.buys).toBe(1);
    expect(s.sells).toBe(1);
    expect(s.valueBought).toBe(1000);
    expect(s.valueSold).toBe(4500);
    expect(s.netValue).toBe(-3500);
    expect(s.netShares).toBe(-200);
  });

  it("missing value counts the trade but adds no money", () => {
    const s = summarizeInsiders([tx({ value: null, price: null })], new Date("2026-10-19T00:00:00Z"));
    expect(s.buys).toBe(1);
    expect(s.valueBought).toBe(0);
  });
});

describe("isUsSymbol", () => {
  it("accepts US symbols, rejects suffixed / index / FX", () => {
    expect(isUsSymbol("AMD")).toBe(true);
    expect(isUsSymbol("BRK-B")).toBe(true);
    expect(isUsSymbol("VUSA.L")).toBe(false);
    expect(isUsSymbol("^NDX")).toBe(false);
    expect(isUsSymbol("EURUSD=X")).toBe(false);
  });
});

describe("getInsiders (EDGAR fetch, mocked)", () => {
  const CIK = 1234;
  const FORM4_KEY = `sec:form4:${CIK}`;
  const CIKMAP_KEY = "sec:cikmap:v1";

  // Module-level fake clock, only ever moving forward: secFetch keeps the last call
  // time in module state, so a clock that jumped back would make it sleep for real.
  let now = 2_000_000_000_000;
  const submissions = (n: number) => ({
    filings: {
      recent: {
        form: Array.from({ length: n }, () => "4"),
        accessionNumber: Array.from({ length: n }, (_, i) => `0000000002-26-00000${i + 1}`),
        filingDate: Array.from({ length: n }, (_, i) => `2026-08-${String(10 + i).padStart(2, "0")}`),
        primaryDocument: Array.from({ length: n }, (_, i) => `xslF345X05/form4_${i + 1}.xml`),
      },
    },
  });
  const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const text = (body: string) => ({ ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body });

  /** Fake EDGAR: ticker map, submissions with `filings` Form 4s, the fixture XML for
   * every filing. `slowAfter` = the XML read (1-based) that pushes the clock past
   * the 60 s deadline. Every call advances the clock 200 ms (> the 150 ms spacing). */
  function mockEdgar(filings: number, slowAfter?: number) {
    let xmlReads = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      now += 200;
      if (url.endsWith("company_tickers.json")) return json({ "0": { cik_str: CIK, ticker: "EXM" }, "1": { cik_str: 99, ticker: "OTHER" } });
      if (url.includes("/submissions/CIK0000001234.json")) return json(submissions(filings));
      if (/\/Archives\/edgar\/data\/1234\/\d+\/form4_\d+\.xml$/.test(url)) {
        xmlReads++;
        if (slowAfter !== undefined && xmlReads >= slowAfter) now += 61_000;
        return text(xml);
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  const urls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => String(c[0]));

  beforeEach(() => {
    cache.store.clear();
    cache.get.mockReset();
    cache.set.mockReset();
    cache.del.mockReset();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    process.env.SEC_EDGAR_USER_AGENT = "trading-desk tests test@example.invalid";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.SEC_EDGAR_USER_AGENT;
  });

  it("not configured / non-US → available:false without touching EDGAR", async () => {
    const f = mockEdgar(1);
    delete process.env.SEC_EDGAR_USER_AGENT;
    expect(await getInsiders("EXM")).toMatchObject({ available: false, reason: expect.stringMatching(/SEC_EDGAR_USER_AGENT/) });
    process.env.SEC_EDGAR_USER_AGENT = "x y@example.invalid";
    expect(await getInsiders("VUSA.L")).toMatchObject({ available: false, reason: expect.stringMatching(/US filers only/) });
    expect(f).not.toHaveBeenCalled();
    // a US symbol with no CIK: only the ticker map is read
    expect(await getInsiders("NOPE")).toMatchObject({ available: false, reason: expect.stringMatching(/no SEC CIK/) });
    expect(urls(f)).toEqual(["https://www.sec.gov/files/company_tickers.json"]);
  });

  it("reads every filing, counts read/failed, sorts newest first and caches 12 h", async () => {
    const f = mockEdgar(3);
    const r = await getInsiders("exm");
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.cik).toBe(CIK);
    expect(r.filingsRead).toBe(3);
    expect(r.filingsFailed).toBe(0);
    expect(r.transactions).toHaveLength(9); // 3 rows in the fixture × 3 filings
    expect(new Set(r.transactions.map((t) => t.accession)).size).toBe(3);
    // filings are read newest first (so a deadline cut drops the oldest)
    expect(urls(f).filter((u) => u.endsWith(".xml")).map((u) => u.split("/").pop())).toEqual(["form4_3.xml", "form4_2.xml", "form4_1.xml"]);
    expect(r.summary90d.days).toBe(90);
    // 1 ticker map + 1 submissions + 3 raw XML reads (XSL folder stripped, no index.json needed)
    expect(urls(f)).toHaveLength(5);
    expect(urls(f).filter((u) => u.endsWith("index.json"))).toEqual([]);
    expect(f.mock.calls[0][1]).toMatchObject({ headers: { "User-Agent": process.env.SEC_EDGAR_USER_AGENT } });
    expect(cache.set).toHaveBeenCalledWith(CIKMAP_KEY, { EXM: CIK, OTHER: 99 }, 24 * 60 * 60);
    expect(cache.set).toHaveBeenCalledWith(FORM4_KEY, expect.objectContaining({ filingsRead: 3 }), 12 * 60 * 60);
  });

  it("60 s deadline: filings not reached count as filingsFailed and a mostly-failed read is NOT cached", async () => {
    const f = mockEdgar(5, 2); // the 2nd XML read pushes the clock past the deadline
    const r = await getInsiders("EXM");
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.filingsRead).toBe(2);
    expect(r.filingsFailed).toBe(3);
    expect(r.filingsRead + r.filingsFailed).toBe(5);
    expect(r.transactions).toHaveLength(6);
    expect(urls(f).filter((u) => u.endsWith(".xml"))).toHaveLength(2); // the other 3 were never requested
    expect(cache.set.mock.calls.map((c) => c[0])).not.toContain(FORM4_KEY);
    expect(cache.set.mock.calls.map((c) => c[0])).toContain(CIKMAP_KEY);
  });

  it("a partial read under half failed is still cached (one bad filing)", async () => {
    const f = mockEdgar(4);
    // fail exactly one XML read with an HTTP error
    const real = f.getMockImplementation()!;
    let seen = 0;
    f.mockImplementation(async (input) => {
      if (/form4_\d+\.xml$/.test(String(input)) && ++seen === 2) {
        now += 200;
        return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
      }
      return real(input);
    });
    const r = await getInsiders("EXM");
    expect(r).toMatchObject({ available: true, filingsRead: 3, filingsFailed: 1 });
    expect(cache.set).toHaveBeenCalledWith(FORM4_KEY, expect.objectContaining({ filingsFailed: 1 }), 12 * 60 * 60);
  });

  it("cache hit: answers from Redis with the 90-day summary recomputed, no EDGAR call", async () => {
    const f = mockEdgar(3);
    cache.store.set(CIKMAP_KEY, { EXM: CIK });
    const tx = parseForm4(xml, { filingDate: "2026-08-14", accession: "a1" });
    cache.store.set(FORM4_KEY, {
      available: true,
      cik: CIK,
      filingsRead: 1,
      filingsFailed: 0,
      transactions: tx,
      summary90d: { days: 90, buys: 99, sells: 99, sharesBought: 0, sharesSold: 0, valueBought: 0, valueSold: 0, netValue: 0, netShares: 0 },
      fetchedAt: "2026-08-14T00:00:00.000Z",
      source: "SEC EDGAR Form 4",
    });
    const r = await getInsiders("EXM");
    expect(r).toMatchObject({ available: true, filingsRead: 1, fetchedAt: "2026-08-14T00:00:00.000Z" });
    if (!r.available) return;
    expect(r.summary90d.buys).not.toBe(99); // recomputed against today, not the stored one
    expect(f).not.toHaveBeenCalled();
    expect(cache.del).not.toHaveBeenCalled();
  });

  it("refresh: drops sec:form4:<cik> first and re-reads EDGAR even though the cache had an entry", async () => {
    const f = mockEdgar(2);
    cache.store.set(CIKMAP_KEY, { EXM: CIK });
    cache.store.set(FORM4_KEY, { available: true, cik: CIK, filingsRead: 1, filingsFailed: 39, transactions: [], summary90d: {}, fetchedAt: "x", source: "SEC EDGAR Form 4" });
    const r = await getInsiders("EXM", { refresh: true });
    expect(cache.del).toHaveBeenCalledWith(FORM4_KEY);
    expect(cache.del.mock.invocationCallOrder[0]).toBeLessThan(f.mock.invocationCallOrder[0]);
    expect(r).toMatchObject({ available: true, filingsRead: 2, filingsFailed: 0 });
    expect(urls(f)).toContain("https://data.sec.gov/submissions/CIK0000001234.json");
    expect(cache.store.get(FORM4_KEY)).toMatchObject({ filingsRead: 2 });
  });
});

describe("mapHolders", () => {
  it("maps and sorts institutions by % held; null without data", () => {
    const h = mapHolders({
      institutionOwnership: {
        ownershipList: [
          { organization: "Small Co", pctHeld: 0.01, position: 10, value: 100, reportDate: new Date("2026-06-30T00:00:00Z") },
          { organization: "Big Co", pctHeld: 0.09, position: 90, value: 900, pctChange: -0.02, reportDate: new Date("2026-06-30T00:00:00Z") },
          { organization: "", pctHeld: 0.5 },
        ],
      },
      majorHoldersBreakdown: { insidersPercentHeld: 0.004, institutionsPercentHeld: 0.7, institutionsCount: 4100 },
    })!;
    expect(h.institutions.map((x) => x.organization)).toEqual(["Big Co", "Small Co"]);
    expect(h.institutions[0].pctChange).toBe(-0.02);
    expect(h.institutions[1].pctChange).toBeNull();
    expect(h.institutions[0].reportDate).toBe("2026-06-30");
    expect(h.institutionsCount).toBe(4100);
    expect(h.institutionsFloatPercentHeld).toBeNull();
    expect(mapHolders({})).toBeNull();
    expect(mapHolders(null)).toBeNull();
  });
});
