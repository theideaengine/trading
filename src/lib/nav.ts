/** The menu: every page of the app, grouped. All of them are always visible. */
export interface NavPage {
  path: string;
  label: string;
}
export interface NavSection {
  label: string;
  pages: NavPage[];
}

const section = (label: string, ...pages: [path: string, label: string][]): NavSection => ({
  label,
  pages: pages.map(([path, name]) => ({ path, label: name })),
});

export const NAV: NavSection[] = [
  section("Overview", ["/dashboard", "Overview"]),
  section("Portfolio", ["/portfolio", "Positions"], ["/performance", "Performance"], ["/analytics", "Analytics"], ["/rebalance", "Rebalance"], ["/goals", "Goals"]),
  section("Watchlists", ["/watchlists", "Watchlists"], ["/alerts", "Alerts"]),
  section("Find ideas", ["/scanner", "Scanner"], ["/in-play", "In play"], ["/screener", "Screener"], ["/signals", "Signals"], ["/setups", "Setups"], ["/relative-strength", "Relative strength"], ["/orb", "Opening range"]),
  section("Markets", ["/market", "Market"], ["/charts", "Charts"], ["/news", "News"], ["/macro", "Economy"], ["/earnings", "Earnings"], ["/crypto", "Crypto"], ["/options", "Options"]),
  section("Plan a trade", ["/plan", "Trade plan"], ["/risk", "Position size"], ["/compare", "Compare"], ["/backtest", "Backtest"], ["/ai-analyst", "AI analyst"]),
  section("Risk", ["/risk-sheet", "Risk sheet"], ["/stress", "Stress test"], ["/exposure", "Exposure"], ["/events", "Events"]),
  section("Records", ["/trades", "Trades"], ["/journal", "Journal"], ["/lots", "Lots and realised"], ["/dividends", "Dividends"]),
  section("Learn", ["/learn", "Learn"]),
  section("Broker sync", ["/ibkr", "Broker sync"]),
  section("Settings", ["/settings", "Settings"]),
];

/** "/risk" must not light up on "/risk-sheet". */
export function isActivePath(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Browser tab title for a path: the menu entry, or the ticker on a stock page. */
export function titleFor(pathname: string): string {
  const stock = /^\/stock\/([^/]+)/.exec(pathname);
  if (stock) return `${decodeURIComponent(stock[1]).toUpperCase()} | Trading desk`;
  const hit = NAV_ROUTES.find((r) => isActivePath(pathname, r.path));
  return hit ? `${hit.label} | Trading desk` : "Trading desk";
}

/** Flat list for the command palette. */
export const NAV_ROUTES = NAV.flatMap((s) => s.pages.map((p) => ({ ...p, group: s.label })));
