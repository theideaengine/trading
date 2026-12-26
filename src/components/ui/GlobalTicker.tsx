"use client";

import { useState, useEffect } from "react";
import LiveTicker from "./LiveTicker";

const DEFAULT_SYMBOLS = ["AMD", "NVDA", "QQQ", "SPY", "^NDX"];

/**
 * App-wide live ticker. Loads the user's held symbols once, falls back to a
 * default watch set when there are no holdings (or the call fails), then hands
 * off to <LiveTicker/> for the polling/render. Rendered in AppShell so it
 * appears on every authenticated page.
 */
export default function GlobalTicker() {
  const [symbols, setSymbols] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/portfolio/symbols")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return;
        const list =
          json?.success && Array.isArray(json.data) && json.data.length
            ? json.data
            : DEFAULT_SYMBOLS;
        setSymbols(list);
      })
      .catch(() => {
        if (!cancelled) setSymbols(DEFAULT_SYMBOLS);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!symbols) return null;
  return <LiveTicker symbols={symbols} />;
}
