import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The dependency-free RSS/Atom extractor (`parseFeed`) is module-private, so it
// is exercised through the smallest exported wrapper, `getNewsFeed`, with the
// four market feeds answered by a stubbed fetch. Movers and the cache are
// mocked so only the RSS axis is under test (one catalyst-join test at the end).

const movers = vi.hoisted(() => ({ getMovers: vi.fn() }));
const yahoo = vi.hoisted(() => ({ getNews: vi.fn() }));
const cache = vi.hoisted(() => ({ getCached: vi.fn(), setCache: vi.fn() }));
const log = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }));

vi.mock("@/lib/services/marketData", () => movers);
vi.mock("@/lib/services/yahooFinance", () => yahoo);
vi.mock("@/lib/services/cache", () => ({ ...cache, TTL: { CATALYSTS: 300 } }));
vi.mock("@/lib/logger", () => ({ logger: log, default: log }));

import { getNewsFeed } from "@/lib/services/news";
import type { MarketMover } from "@/lib/services/marketData";

const NOW = new Date("2031-10-14T13:00:00.000Z");

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Yahoo Finance</title>
<item>
  <title><![CDATA[Fed holds rates & signals <b>patience</b>]]></title>
  <link><![CDATA[https://finance.yahoo.com/news/fed-holds.html]]></link>
  <pubDate>Tue, 14 Oct 2031 12:00:00 GMT</pubDate>
</item>
<item>
  <title>Chip stocks slide as AMD &amp; NVDA fall 5&#37;</title>
  <link>https://finance.yahoo.com/news/chips.html</link>
  <pubDate>Tue, 14 Oct 2031 05:00:00 +0000</pubDate>
</item>
<item>
  <link>https://finance.yahoo.com/no-title.html</link>
  <pubDate>Tue, 14 Oct 2031 12:30:00 GMT</pubDate>
</item>
<item>
  <title>Oil jumps on supply news</title>
  <link>https://finance.yahoo.com/news/oil.html</link>
  <pubDate>not a date</pubDate>
</item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Nasdaq Markets</title>
  <entry>
    <title type="html">Nasdaq 100 hits record &lt;close&gt;</title>
    <link rel="alternate" type="text/html" href="https://www.nasdaq.com/articles/ndx-record"/>
    <updated>2031-10-14T12:45:00Z</updated>
  </entry>
  <entry>
    <title>Treasury yields ease ahead of CPI</title>
    <link href='https://www.nasdaq.com/articles/yields'/>
    <published>2031-10-13T20:00:00Z</published>
  </entry>
</feed>`;

const MALFORMED = `<html><body><h1>503 Service Unavailable</h1><p>no items here</p></body></html>`;

function stubFeeds(byHost: Record<string, string | { status: number }>) {
  const fetchMock = vi.fn(async (url: string) => {
    const hit = Object.entries(byHost).find(([host]) => url.includes(host));
    if (!hit) return { ok: false, status: 404, text: async () => "" };
    const [, body] = hit;
    if (typeof body !== "string") return { ok: false, status: body.status, text: async () => "" };
    return { ok: true, status: 200, text: async () => body };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  cache.getCached.mockReset().mockResolvedValue(null);
  cache.setCache.mockReset().mockResolvedValue(undefined);
  movers.getMovers.mockReset().mockResolvedValue([]);
  yahoo.getNews.mockReset().mockResolvedValue([]);
  log.warn.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("getNewsFeed — RSS 2.0 items", () => {
  it("extracts CDATA titles and links, decodes entities, strips inline tags and parses pubDate", async () => {
    stubFeeds({ "feeds.finance.yahoo.com": RSS, nasdaq: { status: 403 }, cnbc: { status: 403 }, dowjones: { status: 403 } });

    const feed = await getNewsFeed("stock");
    const yahooRows = feed.breaking.filter((h) => h.source === "Yahoo Finance");

    const fed = yahooRows.find((h) => h.title.startsWith("Fed holds"))!;
    expect(fed).toMatchObject({
      title: "Fed holds rates & signals patience",
      link: "https://finance.yahoo.com/news/fed-holds.html",
      publishedAt: "2031-10-14T12:00:00.000Z",
      ageMinutes: 60,
      symbol: null,
      changePercent: null,
      rvol: null,
    });

    const chips = yahooRows.find((h) => h.title.startsWith("Chip stocks"))!;
    expect(chips.title).toBe("Chip stocks slide as AMD & NVDA fall 5%");
    expect(chips.publishedAt).toBe("2031-10-14T05:00:00.000Z");
    expect(chips.ageMinutes).toBe(8 * 60);
  });

  it("drops an item without a title and keeps one whose date does not parse (null date, low weight)", async () => {
    stubFeeds({ "feeds.finance.yahoo.com": RSS, nasdaq: { status: 403 }, cnbc: { status: 403 }, dowjones: { status: 403 } });

    const { breaking } = await getNewsFeed("stock");
    expect(breaking.some((h) => h.link === "https://finance.yahoo.com/no-title.html")).toBe(false);

    const oil = breaking.find((h) => h.title === "Oil jumps on supply news")!;
    expect(oil.publishedAt).toBeNull();
    expect(oil.ageMinutes).toBeNull();
    // recencyWeight(null) = 0.15 × Yahoo weight 1.0
    expect(oil.score).toBe(0.15);
  });

  it("scores fresher headlines higher and sorts descending", async () => {
    stubFeeds({ "feeds.finance.yahoo.com": RSS, nasdaq: { status: 403 }, cnbc: { status: 403 }, dowjones: { status: 403 } });

    const { breaking } = await getNewsFeed("stock");
    const scores = breaking.map((h) => h.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(breaking[0].title).toBe("Fed holds rates & signals patience"); // 60 min old
    expect(breaking[0].score).toBe(Math.round(Math.exp(-60 / 60 / 8) * 100) / 100);
  });
});

describe("getNewsFeed — Atom entries", () => {
  it("reads <link href> and <updated>/<published>, and attributes the rows to the feed's source", async () => {
    stubFeeds({ "feeds.finance.yahoo.com": { status: 403 }, nasdaq: ATOM, cnbc: { status: 403 }, dowjones: { status: 403 } });

    const { breaking } = await getNewsFeed("stock");
    expect(breaking).toHaveLength(2);
    expect(breaking.every((h) => h.source === "Nasdaq")).toBe(true);

    const record = breaking.find((h) => h.title.startsWith("Nasdaq 100"))!;
    expect(record).toMatchObject({
      title: "Nasdaq 100 hits record <close>",
      link: "https://www.nasdaq.com/articles/ndx-record",
      publishedAt: "2031-10-14T12:45:00.000Z",
      ageMinutes: 15,
    });

    const yields = breaking.find((h) => h.title.startsWith("Treasury"))!;
    expect(yields.link).toBe("https://www.nasdaq.com/articles/yields"); // single-quoted href
    expect(yields.publishedAt).toBe("2031-10-13T20:00:00.000Z"); // <published> fallback
  });
});

describe("getNewsFeed — bad or missing feeds", () => {
  it("a malformed body yields no headlines and a non-OK feed is skipped with a warning", async () => {
    stubFeeds({ "feeds.finance.yahoo.com": MALFORMED, nasdaq: { status: 403 }, cnbc: { status: 503 }, dowjones: { status: 404 } });

    const feed = await getNewsFeed("stock");
    expect(feed.breaking).toEqual([]);
    expect(feed.catalysts).toEqual([]);
    expect(feed.assetClass).toBe("stock");
    expect(feed.generatedAt).toBe(NOW.toISOString());
    // three unreachable feeds warned; the malformed one parsed to zero rows silently
    expect(log.warn).toHaveBeenCalledTimes(3);
  });

  it("a fetch that throws (timeout / DNS) is treated like an unreachable feed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const feed = await getNewsFeed("stock");
    expect(feed.breaking).toEqual([]);
    expect(log.warn).toHaveBeenCalledTimes(4);
  });

  it("de-duplicates the same headline carried by two feeds (first 80 chars, case-insensitive)", async () => {
    const dup = `<rss><channel><item><title>FED HOLDS RATES &amp; SIGNALS PATIENCE</title><link>https://cnbc.example/x</link></item></channel></rss>`;
    stubFeeds({ "feeds.finance.yahoo.com": RSS, nasdaq: { status: 403 }, cnbc: dup, dowjones: { status: 403 } });

    const { breaking } = await getNewsFeed("stock");
    const fedRows = breaking.filter((h) => h.title.toLowerCase().startsWith("fed holds"));
    expect(fedRows).toHaveLength(1);
    expect(fedRows[0].source).toBe("Yahoo Finance"); // the higher-weighted feed is listed first
  });

  it("sends a browser-like UA and an RSS Accept header to every feed", async () => {
    const fetchMock = stubFeeds({ yahoo: RSS, nasdaq: ATOM, cnbc: MALFORMED, dowjones: MALFORMED });
    await getNewsFeed("stock");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchMock.mock.calls as unknown as [string, RequestInit & { headers: Record<string, string> }][]) {
      expect(init.headers["User-Agent"]).toMatch(/^Mozilla\/5\.0/);
      expect(init.headers.Accept).toContain("application/rss+xml");
    }
  });
});

describe("getNewsFeed — cache and catalysts", () => {
  it("returns the cached feed without fetching anything", async () => {
    const cached = { generatedAt: "x", assetClass: "stock", breaking: [], catalysts: [] };
    cache.getCached.mockResolvedValueOnce(cached);
    const fetchMock = stubFeeds({});
    expect(await getNewsFeed("stock")).toBe(cached);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(movers.getMovers).not.toHaveBeenCalled();
  });

  it("stores a fresh feed under news:feed:<assetClass> with the CATALYSTS TTL", async () => {
    stubFeeds({ yahoo: RSS });
    await getNewsFeed("crypto");
    expect(cache.setCache).toHaveBeenCalledWith("news:feed:crypto", expect.objectContaining({ assetClass: "crypto" }), 300);
  });

  it("joins each mover to its freshest headline, falls back to a no-headline row, and maps crypto to -USD", async () => {
    stubFeeds({});
    const mover = (symbol: string, changePercent: number, assetClass: "stock" | "crypto" = "stock"): MarketMover =>
      ({ symbol, rawSymbol: symbol, assetClass, name: symbol, price: 1, changePercent, volume: 1, dollarVolume: 1, high: 1, low: 1, rvol: 2.5, open: null, prevClose: null, week52High: null, week52Low: null, tsEvent: NOW.toISOString(), tsInit: NOW.toISOString() }) as unknown as MarketMover;
    movers.getMovers.mockResolvedValueOnce([mover("AMD", 7.5), mover("BTC", -3.25, "crypto")]);
    yahoo.getNews.mockImplementation(async (sym: string) =>
      sym === "AMD" ? [{ title: "AMD rallies on guidance", link: "https://y/amd", publisher: "Yahoo", publishedAt: "2031-10-14T12:30:00.000Z", thumbnail: null }] : [],
    );

    const { catalysts } = await getNewsFeed("all");
    expect(yahoo.getNews).toHaveBeenCalledWith("AMD", 1);
    expect(yahoo.getNews).toHaveBeenCalledWith("BTC-USD", 1);

    const amd = catalysts.find((c) => c.symbol === "AMD")!;
    expect(amd).toMatchObject({ title: "AMD rallies on guidance", link: "https://y/amd", source: "Yahoo Finance", ageMinutes: 30, changePercent: 7.5, rvol: 2.5 });

    const btc = catalysts.find((c) => c.symbol === "BTC")!;
    expect(btc).toMatchObject({ title: "BTC -3.3% — no headline yet", link: null, source: "Movers", publishedAt: null, ageMinutes: null });
    expect(catalysts[0].symbol).toBe("AMD"); // bigger move × fresher = higher score
  });
});
