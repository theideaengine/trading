"use client";

import { useEffect, useState } from "react";
import { Box, Card, CardContent, Typography } from "@mui/material";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { themeColors } from "@/lib/theme-constants";

interface DrawdownData {
  series: { date: string; value: number; peak: number; drawdownPct: number }[];
  current: { drawdownPct: number; peakDate: string | null; peakValue: number; daysSincePeak: number };
  max: { drawdownPct: number; peakDate: string | null; troughDate: string | null };
  start: string | null;
  snapshotDates: number;
  /** Portfolios without a snapshot on the latest day. */
  partial?: string[];
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

/** Thin drawdown strip for the whole book (daily snapshots in the base currency). History starts at
 * the first full snapshot — nothing is backfilled from today's positions. */
export default function DrawdownStrip() {
  const [data, setData] = useState<DrawdownData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/performance/drawdown")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return;
        if (j?.success) setData(j.data);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  if (failed || !data) return null;

  const cur = data.current.drawdownPct;
  const color = cur <= -10 ? themeColors.error : cur < 0 ? themeColors.warning : themeColors.success;

  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, flexWrap: "wrap" }}>
            <Typography
              sx={{ color: themeColors.textMuted, fontWeight: 600, fontSize: "0.8125rem" }}
            >
              Drawdown
            </Typography>
            <Typography sx={{ fontWeight: 600, fontSize: "1.1rem", color, fontVariantNumeric: "tabular-nums" }}>
              {data.series.length ? `${cur.toFixed(1)}%` : "—"}
            </Typography>
            {data.series.length > 0 && (
              <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                from the {fmtDate(data.current.peakDate)} peak · {data.current.daysSincePeak}d · max{" "}
                {data.max.drawdownPct.toFixed(1)}%
                {data.max.troughDate ? ` (${fmtDate(data.max.troughDate)})` : ""}
              </Typography>
            )}
          </Box>
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            {data.start ? `history starts ${fmtDate(data.start)} · ${data.snapshotDates} daily snapshots` : "no daily snapshots yet"}
          </Typography>
        </Box>
        {(data.partial?.length ?? 0) > 0 && (
          <Typography variant="caption" sx={{ display: "block", color: themeColors.warning }}>
            Partial: no current snapshot for {data.partial!.join(", ")}.
          </Typography>
        )}
        {data.series.length > 1 && (
          <Box sx={{ height: 44, mt: 0.5 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.series} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                <YAxis hide domain={[Math.min(-1, data.max.drawdownPct * 1.1), 0]} />
                <Tooltip
                  formatter={(v) => [`${Number(v).toFixed(2)}%`, "drawdown"]}
                  labelFormatter={(l) => fmtDate(String(l))}
                  contentStyle={{ fontSize: 12 }}
                />
                <Area type="monotone" dataKey="drawdownPct" stroke={themeColors.error} fill={themeColors.error} fillOpacity={0.18} strokeWidth={1.5} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
