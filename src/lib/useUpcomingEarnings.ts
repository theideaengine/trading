"use client";

import { useEffect, useState } from "react";

export interface UpcomingEarning {
  date: string;
  days: number; // calendar days from today
}

/** Fetches the user's upcoming earnings (holdings + watchlist) once and returns
 * a ticker -> {date, days} map, so any page can flag "reports in N days" and
 * warn before holding through an earnings print. */
export function useUpcomingEarnings(): Map<string, UpcomingEarning> {
  const [map, setMap] = useState<Map<string, UpcomingEarning>>(new Map());

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/earnings");
        const json = await res.json();
        if (!alive || !json.success) return;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const m = new Map<string, UpcomingEarning>();
        for (const e of json.data.upcoming ?? []) {
          // The earnings API keys events by `symbol`.
          const sym = e.symbol ?? e.ticker;
          if (!sym || !e.date) continue;
          const d = new Date(e.date);
          const days = Math.round((d.getTime() - today.getTime()) / 86_400_000);
          if (days < 0) continue;
          const prev = m.get(sym);
          if (!prev || days < prev.days) m.set(sym, { date: e.date, days });
        }
        setMap(m);
      } catch {
        /* silent */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return map;
}
