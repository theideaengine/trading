/* Free news engine — ZERO LLM tokens. Two complementary discovery axes for a
 * news/momentum trader:
 *   1. Breaking/macro: market-wide RSS feeds (news-FIRST — a catalyst surfaces
 *      before the stock is a top mover).
 *   2. Movers & catalysts: top movers (free Yahoo) joined to their freshest
 *      ticker-tagged headline (mover-first — what's moving and why).
 * Ranking is pure math (recency × source/move weight). No AI needed.
 * The optional AI summary lives in a separate, opt-in route. Research only. */

import { getMovers, type MarketMover, type AssetClass } from "./marketData";
import { getNews } from "./yahooFinance";
import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";

export interface Headline {
  title: string;
  link: string | null;
  source: string;
  publishedAt: string | null;
  ageMinutes: number | null;
  /** Set when the headline is tied to a moving symbol. */
  symbol: string | null;
  changePercent: number | null;
  rvol: number | null;
  score: number;
}

export interface NewsFeed {
  generatedAt: string;
  assetClass: AssetClass | "all";
  breaking: Headline[];
  catalysts: Headline[];
}

// Market-wide RSS — no key. Any that fail (403/timeout from a datacenter IP)
// are skipped; the Yahoo-backed catalyst axis is the reliable backbone.
const MARKET_FEEDS: { url: string; source: string; weight: number }[] = [
  {
    url: "https://feeds.finance.yahoo.com/rss/2.0/headline?s=SPY,QQQ,DIA&region=US&lang=en-US",
    source: "Yahoo Finance",
    weight: 1.0,
  },
  {
    url: "https://www.nasdaq.com/feed/rssoutbound?category=Markets",
    source: "Nasdaq",
    weight: 0.9,
  },
  {
    url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362",
    source: "CNBC",
    weight: 0.9,
  },
  {
    url: "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    source: "MarketWatch",
    weight: 0.85,
  },
];

const TOP_MOVERS_PER_SIDE = 8;
const NEWS_CONCURRENCY = 4;

/** Recency multiplier: 1.0 fresh, half-life ~5.5h, floor 0.1. */
function recencyWeight(ageMinutes: number | null): number {
  if (ageMinutes === null) return 0.15;
  return Math.max(0.1, Math.exp(-ageMinutes / 60 / 8));
}

function ageMinutesOf(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&[a-z#0-9]+;/gi, (m) => HTML_ENTITIES[m.toLowerCase()] ?? m)
    .trim();
}

/** Pull the first <tag>…</tag> (CDATA-aware) from an item/entry block. */
function tag(block: string, name: string): string | null {
  const m = block.match(
    new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"),
  );
  if (!m) return null;
  const cdata = m[1].match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  const raw = cdata ? cdata[1] : m[1];
  return decodeEntities(raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

/** Atom <link href="…"/> or RSS <link>…</link>. */
function linkOf(block: string): string | null {
  const href = block.match(/<link[^>]*href=["']([^"']+)["']/i);
  if (href) return href[1];
  return tag(block, "link");
}

/**
 * Dependency-free RSS-2.0 / Atom parse. Splits on <item>/<entry> blocks and
 * extracts title, link, and date — enough for a headline feed; no XML lib.
 */
function parseFeed(
  body: string,
): { title: string; link: string | null; pubDate: string | null }[] {
  const blocks =
    body.match(/<item[\s\S]*?<\/item>/gi) ??
    body.match(/<entry[\s\S]*?<\/entry>/gi) ??
    [];
  const out: { title: string; link: string | null; pubDate: string | null }[] =
    [];
  for (const block of blocks) {
    const title = tag(block, "title");
    if (!title) continue;
    const when =
      tag(block, "pubDate") ?? tag(block, "updated") ?? tag(block, "published");
    let iso: string | null = null;
    if (when) {
      const t = new Date(when).getTime();
      iso = Number.isNaN(t) ? null : new Date(t).toISOString();
    }
    out.push({ title, link: linkOf(block), pubDate: iso });
  }
  return out;
}

async function fetchFeed(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        // A browser-like UA — several feeds 403 a bare fetch agent.
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Accept: "application/rss+xml, application/xml, text/xml, */*",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function buildBreaking(): Promise<Headline[]> {
  const settled = await Promise.all(
    MARKET_FEEDS.map(async (f) => {
      const body = await fetchFeed(f.url);
      if (!body) {
        logger.warn("News feed unreachable", { source: f.source });
        return [];
      }
      return parseFeed(body).map((row) => {
        const ageMinutes = ageMinutesOf(row.pubDate);
        return {
          title: row.title,
          link: row.link,
          source: f.source,
          publishedAt: row.pubDate,
          ageMinutes,
          symbol: null,
          changePercent: null,
          rvol: null,
          score: Math.round(recencyWeight(ageMinutes) * f.weight * 100) / 100,
        } satisfies Headline;
      });
    }),
  );

  const seen = new Set<string>();
  const merged: Headline[] = [];
  for (const h of settled.flat()) {
    const key = h.title.toLowerCase().slice(0, 80);
    if (!h.title || seen.has(key)) continue;
    seen.add(key);
    merged.push(h);
  }
  merged.sort((a, b) => b.score - a.score);
  return merged.slice(0, 25);
}

function newsSymbol(m: MarketMover): string {
  return m.assetClass === "crypto" ? `${m.symbol}-USD` : m.symbol;
}

async function buildCatalysts(
  assetClass: AssetClass | "all",
): Promise<Headline[]> {
  const movers = await getMovers(assetClass);
  if (movers.length === 0) return [];

  const byChange = [...movers].sort(
    (a, b) => b.changePercent - a.changePercent,
  );
  const candidates = dedupe([
    ...byChange.slice(0, TOP_MOVERS_PER_SIDE),
    ...byChange.slice(-TOP_MOVERS_PER_SIDE),
  ]);

  const out: Headline[] = [];
  await mapLimit(candidates, NEWS_CONCURRENCY, async (m) => {
    let top: { title: string; link: string; publishedAt: string } | null = null;
    try {
      const news = await getNews(newsSymbol(m), 1);
      top = news[0] ?? null;
    } catch {
      /* mover stays, headline null */
    }
    const ageMinutes = top ? ageMinutesOf(top.publishedAt) : null;
    out.push({
      title: top?.title ?? `${m.symbol} ${m.changePercent >= 0 ? "+" : ""}${m.changePercent.toFixed(1)}% — no headline yet`,
      link: top?.link ?? null,
      source: top ? "Yahoo Finance" : "Movers",
      publishedAt: top?.publishedAt ?? null,
      ageMinutes,
      symbol: m.symbol,
      changePercent: m.changePercent,
      rvol: m.rvol,
      score:
        Math.round(Math.abs(m.changePercent) * recencyWeight(ageMinutes) * 10) /
        10,
    });
  });
  out.sort((a, b) => b.score - a.score);
  return out;
}

export async function getNewsFeed(
  assetClass: AssetClass | "all" = "stock",
): Promise<NewsFeed> {
  const cacheKey = `news:feed:${assetClass}`;
  const cached = await getCached<NewsFeed>(cacheKey);
  if (cached) return cached;

  // Breaking/macro RSS is asset-agnostic; only the mover catalysts are filtered.
  const [breaking, catalysts] = await Promise.all([
    buildBreaking(),
    buildCatalysts(assetClass),
  ]);

  const feed: NewsFeed = {
    generatedAt: new Date().toISOString(),
    assetClass,
    breaking,
    catalysts,
  };
  await setCache(cacheKey, feed, TTL.CATALYSTS);
  return feed;
}

function dedupe(movers: MarketMover[]): MarketMover[] {
  const seen = new Set<string>();
  const out: MarketMover[] = [];
  for (const m of movers) {
    const key = `${m.assetClass}:${m.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length))
    .fill(null)
    .map(async () => {
      while (cursor < items.length) await worker(items[cursor++]);
    });
  await Promise.all(runners);
}
