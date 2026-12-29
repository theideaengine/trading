"use client";

// Overview: a harbour at dusk in a wide frame. Your positions are flags on the water, the day is written large
// in the lower third, and the next date that matters is the ticket on the right.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import DrawdownStrip from "@/components/ui/DrawdownStrip";
import Sparkline from "@/components/ui/Sparkline";
import NewsFeed from "@/components/stock/NewsFeed";
import type { UpcomingEvent } from "@/lib/services/upcomingEvents";
import { useMoney } from "@/components/ui/BaseCurrency";
import { mergeHoldings, movedMost, noEventText, type Holding } from "@/lib/services/overview";
import { formatPrice } from "@/lib/formatCurrency";

type Position = Holding;
interface Live {
  portfolios: { id: string; positions: Position[] }[];
  totals: { value: number; dailyChange: number; unrealizedPL: number; portfoliosExcluded: number } | null;
}
interface Market {
  regime: { trend: "Bullish" | "Bearish" | "Mixed"; vix: number | null; vixLabel: string | null };
  breadth: { pctGreen: number; total: number };
}
interface Index { ticker: string; name: string; price: number; pct: number; spark: number[] }
interface Mover { symbol: string; name: string; price: number; changePercent: number }
interface Watchlist { id: string; name: string; items: { id: string; ticker: string; notes: string | null; targetPrice: number | null }[] }

// The index funds that follow each index: their prices are fund prices, not index levels, and are labelled so.
const INDICES = [["SPY", "S&P 500 (SPY)"], ["QQQ", "Nasdaq 100 (QQQ)"], ["DIA", "Dow Jones (DIA)"], ["IWM", "Russell 2000 (IWM)"]] as const;
/** Where the flags stand, in percent of the picture: open water, above the headline and left of the light. */
const SPOTS = [[5, 10], [29, 18], [54, 9], [77, 17], [16, 33], [42, 36], [66, 31], [88, 6]] as const;

const pct = (n: number) => `${n > 0.004 ? "+" : n < -0.004 ? "−" : ""}${Math.abs(n).toFixed(2)} %`;
const tone = (n: number) => (n > 0.004 ? "up" : n < -0.004 ? "down" : "flat");
const usd = (n: number) => `$${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function get<T>(url: string): Promise<T | null> {
  try {
    const j = await (await fetch(url)).json();
    return j?.success ? (j.data as T) : null;
  } catch {
    return null;
  }
}

export default function OverviewPage() {
  const { money, currency } = useMoney();
  const [live, setLive] = useState<Live | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [upcoming, setUpcoming] = useState<{ events: UpcomingEvent[]; tracked: number | null; uncovered: string[] } | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [indices, setIndices] = useState<Index[] | null>(null);
  const [movers, setMovers] = useState<Mover[] | null>(null);
  const [lists, setLists] = useState<Watchlist[] | null>(null);

  useEffect(() => {
    let on = true;
    const put = <T,>(set: (v: T) => void) => (v: T) => { if (on) set(v); };
    get<Live>("/api/portfolio/live").then((v) => { if (on) { setLive(v); setLoaded(true); } });
    get<{ events: UpcomingEvent[]; tracked: number; uncovered: string[] }>("/api/events/upcoming").then((v) => put(setUpcoming)(v ?? { events: [], tracked: null, uncovered: [] }));
    get<Market>("/api/market/overview").then(put(setMarket));
    get<{ catalysts: Mover[] }>("/api/catalysts?assetClass=stock").then((v) => put(setMovers)(v?.catalysts?.slice(0, 5) ?? []));
    get<Watchlist[]>("/api/watchlists").then((v) => put(setLists)(v ?? []));
    Promise.all(
      INDICES.map(async ([ticker, name]) => {
        const [q, h] = await Promise.all([
          get<{ quote?: { price: number; changePercent: number } }>(`/api/stocks/${ticker}`),
          get<{ close: number }[]>(`/api/stocks/${ticker}/history?period=1mo`),
        ]);
        return q?.quote ? [{ ticker, name, price: q.quote.price, pct: q.quote.changePercent, spark: Array.isArray(h) ? h.map((d) => d.close) : [] }] : [];
      }),
    ).then((v) => put(setIndices)(v.flat()));
    return () => { on = false; };
  }, []);

  const positions = mergeHoldings(live?.portfolios.flatMap((b) => b.positions) ?? []);
  const value = live?.totals?.value ?? 0;
  const day = live?.totals?.dailyChange ?? 0;
  const main = movedMost(positions, day);
  const foreign = positions.some((p) => p.positionCurrency.toUpperCase() !== currency);
  const unpriced = positions.filter((p) => p.unpriced).map((p) => p.ticker);
  const head = !loaded ? "Reading your positions" : positions.length === 0 ? "No positions yet." : Math.abs(day) < 1 ? "No change today." : `${day > 0 ? "Up" : "Down"} ${money(Math.abs(day))} today.`;
  const next = upcoming?.events.find((e) => e.held) ?? upcoming?.events[0];

  return (
    <>
      <section className="coast" aria-label="Your day">
        <ul className="flags">
          {positions.slice(0, SPOTS.length).map((p, i) => (
            <li key={p.ticker} style={{ left: `${SPOTS[i][0]}%`, top: `${SPOTS[i][1]}%` }}>
              <Link className={`flag ${tone(p.dailyChangePercent)}`} href={`/stock/${p.ticker}`}>
                <b>{p.ticker}</b>
                <span>{pct(p.dailyChangePercent)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="third">
          <div className="third-say">
            <h1>{head}</h1>
            {loaded && positions.length > 0 && (
              <p>
                {money(value)} in {positions.length} {positions.length === 1 ? "position" : "positions"}.
                {main && Math.abs(day) >= 1 && ` ${main.ticker} moved it most.`}
                {Math.abs(day) >= 1 && foreign && " Today counts price moves, not exchange rate moves."}
                {unpriced.length > 0 && ` No price for ${unpriced.join(", ")}, so not counted.`}
                {(live?.totals?.portfoliosExcluded ?? 0) > 0 && " One account is left out because an exchange rate is missing."}
              </p>
            )}
            {loaded && positions.length === 0 && (
              <p>
                {live ? "Add your first one or import a file from your broker." : "The app did not get an answer. Reload the page to try again."} <Link href="/portfolio">Open positions</Link>
              </p>
            )}
          </div>
          {upcoming && <Ticket event={next} none={noEventText(upcoming.tracked, upcoming.uncovered.length)} />}
        </div>
      </section>

      <div className="tiles">
        <Tile title="Your positions" href="/portfolio" link="All positions" wide>
          {!loaded ? <Wait /> : positions.length === 0 ? <p className="soft">Your shares appear here once you have added them.</p> : (
            <table>
              <thead><tr><th>Share</th><th>Value</th><th>Today</th><th>Since bought</th></tr></thead>
              <tbody>
                {positions.slice(0, 7).map((p) => (
                  <tr key={p.ticker}>
                    <td><Link href={`/stock/${p.ticker}`}>{p.ticker}</Link></td>
                    <td>{p.valueInTotals == null ? (p.unpriced ? "no price" : "no rate") : money(p.valueInTotals)}</td>
                    <td className={tone(p.dailyChangePercent)}>{p.unpriced ? "—" : pct(p.dailyChangePercent)}</td>
                    <td className={tone(p.unrealizedPLPercent)}>{p.unpriced ? "—" : pct(p.unrealizedPLPercent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {positions.some((p) => p.fxLeftOut) && <p className="soft">“Since bought” leaves out exchange rate moves since the purchase.</p>}
        </Tile>
        <Tile title="The market" href="/market" link="Market">
          {market && (
            <p className="soft">
              {market.regime.trend === "Bullish" ? "S&P 500 (SPY) is above its 50 and 200 day averages" : market.regime.trend === "Bearish" ? "S&P 500 (SPY) is below its 50 and 200 day averages" : "S&P 500 (SPY) is between its 50 and 200 day averages"}. {Math.round(market.breadth.pctGreen)} % of the {market.breadth.total} names on the scanner list are up today
              {market.regime.vix != null && `, VIX ${market.regime.vix.toFixed(1)}`}.
            </p>
          )}
          {!indices ? <Wait /> : indices.length === 0 ? <p className="soft">Market prices are not available right now.</p> : (
            <ul className="rows">
              {indices.map((x) => (
                <li key={x.ticker}>
                  <Link href={`/stock/${x.ticker}`}>
                    <span>{x.name}<small>{usd(x.price)}</small></span>
                    <span className="spark"><Sparkline points={x.spark} color={x.pct < 0 ? "var(--error)" : "var(--success)"} height={30} /></span>
                    <b className={tone(x.pct)}>{pct(x.pct)}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile title="Moving today" href="/in-play" link="In play">
          {!movers ? <Wait /> : movers.length === 0 ? <p className="soft">Nothing stands out right now.</p> : (
            <ul className="rows">
              {movers.map((m) => (
                <li key={m.symbol}>
                  <Link href={`/stock/${m.symbol}`}>
                    <span>{m.symbol}<small>{m.name}</small></span>
                    <b className={tone(m.changePercent)}>{pct(m.changePercent)}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile title={lists?.[0]?.name ?? "Watchlist"} href="/watchlists" link="Watchlists">
          {!lists ? <Wait /> : !lists[0]?.items.length ? <p className="soft">Put shares you want to follow on a list.</p> : (
            <ul className="rows">
              {lists[0].items.slice(0, 5).map((w) => (
                <li key={w.id}>
                  <Link href={`/stock/${w.ticker}`}>
                    <span>{w.ticker}{w.notes && <small>{w.notes}</small>}</span>
                    {w.targetPrice != null && <b>target {formatPrice(w.targetPrice)}</b>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile title="News" href="/news" link="All news" wide>
          <NewsFeed ticker="SPY" compact />
        </Tile>
        <Brief />
      </div>
      <DrawdownStrip />
      <p className="soft foot">For information only, not financial advice. The desk cannot place orders.</p>
    </>
  );
}

function Ticket({ event, none }: { event?: UpcomingEvent; none: string }) {
  if (!event)
    return (
      <aside className="ticket">
        <span>Next up</span>
        <strong>{none}</strong>
        {none !== "Nothing in the next 14 days" && <Link href="/events">Open Events to look them up</Link>}
      </aside>
    );
  const date = new Date(`${event.date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return (
    <Link className="ticket" href="/events">
      <span>Next up, {date}</span>
      <strong>{event.ticker} {event.kind === "earnings" ? "reports its figures" : "goes ex-dividend"}</strong>
      <em>{event.daysAway === 0 ? "today" : event.daysAway === 1 ? "tomorrow" : `in ${event.daysAway} days`}</em>
      {event.kind === "earnings" && event.estimated && <small>Estimated date</small>}
    </Link>
  );
}

function Tile({ title, href, link, wide, children }: { title: string; href: string; link: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={wide ? "tile wide" : "tile"}>
      <h2>{title}<Link href={href}>{link}</Link></h2>
      {children}
    </section>
  );
}

const Wait = () => <p className="soft" role="status">Loading</p>;

/** The optional summary by your own local AI. Asked for on its own because it is slow. */
function Brief() {
  const [state, setState] = useState<{ text?: string; error?: string } | null>(null);
  const load = useCallback(async () => {
    setState(null);
    try {
      const r = await (await fetch("/api/market/brief")).json();
      setState(r?.success && r.data?.brief ? { text: r.data.brief } : { error: typeof r?.error === "string" ? r.error : "The summary is not available right now." });
    } catch {
      setState({ error: "The app did not answer." });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <section className="tile">
      <h2>The day in short<button onClick={load} disabled={!state}>Write again</button></h2>
      {!state ? <Wait /> : <p className={state.error ? "soft" : "brief"}>{state.text ?? state.error}</p>}
    </section>
  );
}
