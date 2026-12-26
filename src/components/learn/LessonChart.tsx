"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Chip, Skeleton, Typography } from "@mui/material";
import {
  createChart, CandlestickSeries, LineSeries, HistogramSeries,
  ColorType,
  LineStyle,
  type IChartApi,
} from "lightweight-charts";
import { themeColors } from "@/lib/theme-constants";
import { sma, ema, bollingerBands, rsi, macd } from "@/lib/services/analytics/indicators";
import type { LessonChartSpec, OverlayKind } from "@/lib/learn/types";

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const OVERLAY_STYLE: Record<
  OverlayKind,
  { label: string; color: string; width: 1 | 2 }
> = {
  sma20: { label: "SMA 20", color: "#f2c46b", width: 1 },
  sma50: { label: "SMA 50", color: "#6cc9da", width: 2 },
  sma200: { label: "SMA 200", color: "#8fcbb4", width: 2 },
  ema9: { label: "EMA 9", color: "#ffb199", width: 1 },
  ema20: { label: "EMA 20", color: "#ff8a66", width: 2 },
  bollinger20: { label: "Bollinger (20, 2)", color: "#b4dccd", width: 1 },
};

/* Renders the lesson's concept on REAL current market data: candles + volume,
 * the lesson's indicator overlays, and an optional RSI/MACD sub-pane with a
 * synced time scale (same pattern as IbkrLiveChart). */
export default function LessonChart({ spec }: { spec: LessonChartSpec }) {
  const mainRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Canvas charts can't resolve CSS vars — real per-mode hex needed.
  const axisText = "#bccddb";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/stocks/${spec.ticker}/history?period=${spec.period}`,
        );
        const json = await res.json();
        if (cancelled) return;
        if (json.success && Array.isArray(json.data) && json.data.length > 0) {
          setBars(json.data);
        } else {
          setFailed(true);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [spec.ticker, spec.period]);

  useEffect(() => {
    if (!bars || !mainRef.current) return;
    const charts: IChartApi[] = [];
    const baseOptions = {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: axisText,
      },
      grid: {
        vertLines: { color: "rgba(108, 201, 218, 0.06)" },
        horzLines: { color: "rgba(108, 201, 218, 0.06)" },
      },
      rightPriceScale: { borderColor: "rgba(108, 201, 218, 0.15)" },
      timeScale: { borderColor: "rgba(108, 201, 218, 0.15)" },
    } as const;

    const chart = createChart(mainRef.current, {
      ...baseOptions,
      width: mainRef.current.clientWidth,
      height: 380,
    });
    charts.push(chart);

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: "#6ee0c4",
      downColor: "#ff8593",
      borderUpColor: "#6ee0c4",
      borderDownColor: "#ff8593",
      wickUpColor: "#6ee0c4",
      wickDownColor: "#ff8593",
    });
    candles.setData(
      bars.map((d) => ({
        time: d.date,
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
      })),
    );

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volume.setData(
      bars.map((d) => ({
        time: d.date,
        value: d.volume,
        color:
          d.close >= d.open
            ? "rgba(110, 224, 196, 0.3)"
            : "rgba(255, 133, 147, 0.3)",
      })),
    );

    const closes = bars.map((b) => b.close);
    const lineData = (series: (number | null)[]) =>
      bars
        .map((b, i) => ({ time: b.date, value: series[i] }))
        .filter((p): p is { time: string; value: number } => p.value != null);

    for (const kind of spec.overlays ?? []) {
      const style = OVERLAY_STYLE[kind];
      if (kind === "bollinger20") {
        const bb = bollingerBands(closes, 20, 2);
        for (const band of [bb.upper, bb.middle, bb.lower]) {
          chart
            .addSeries(LineSeries, {
              color: style.color,
              lineWidth: 1,
              lineStyle: band === bb.middle ? LineStyle.Solid : LineStyle.Dashed,
              priceLineVisible: false,
              lastValueVisible: false,
            })
            .setData(lineData(band));
        }
        continue;
      }
      const series =
        kind === "sma20"
          ? sma(closes, 20)
          : kind === "sma50"
            ? sma(closes, 50)
            : kind === "sma200"
              ? sma(closes, 200)
              : kind === "ema9"
                ? ema(closes, 9)
                : ema(closes, 20);
      chart
        .addSeries(LineSeries, {
          color: style.color,
          lineWidth: style.width,
          priceLineVisible: false,
          lastValueVisible: false,
        })
        .setData(lineData(series));
    }

    // Optional indicator sub-pane (separate chart, synced time scale).
    if (spec.pane && paneRef.current) {
      const sub = createChart(paneRef.current, {
        ...baseOptions,
        width: paneRef.current.clientWidth,
        height: 140,
      });
      charts.push(sub);

      if (spec.pane === "rsi") {
        const series = sub.addSeries(LineSeries, {
          color: "#ff8a66",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        series.setData(lineData(rsi(closes, 14)));
        for (const level of [30, 70]) {
          series.createPriceLine({
            price: level,
            color: "rgba(108, 201, 218, 0.45)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: "",
          });
        }
      } else {
        const m = macd(closes);
        sub
          .addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false })
          .setData(
            bars
              .map((b, i) => ({
                time: b.date,
                value: m.histogram[i],
                color:
                  (m.histogram[i] ?? 0) >= 0
                    ? "rgba(110, 224, 196, 0.5)"
                    : "rgba(255, 133, 147, 0.5)",
              }))
              .filter(
                (p): p is { time: string; value: number; color: string } =>
                  p.value != null,
              ),
          );
        sub
          .addSeries(LineSeries, {
            color: "#6cc9da",
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          })
          .setData(lineData(m.macd));
        sub
          .addSeries(LineSeries, {
            color: "#f2c46b",
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
          })
          .setData(lineData(m.signal));
      }
    }

    // Sync horizontal scroll/zoom across panes (guard against feedback loops).
    let syncing = false;
    for (const src of charts) {
      src.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (syncing || !range) return;
        syncing = true;
        for (const tgt of charts)
          if (tgt !== src) tgt.timeScale().setVisibleLogicalRange(range);
        syncing = false;
      });
    }
    chart.timeScale().fitContent();

    const observer = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect;
      for (const c of charts) c.applyOptions({ width });
    });
    observer.observe(mainRef.current);

    return () => {
      observer.disconnect();
      for (const c of charts) c.remove();
    };
  }, [bars, spec.overlays, spec.pane, axisText]);

  if (failed) {
    return (
      <Typography variant="body2" sx={{ color: themeColors.textMuted, py: 2 }}>
        Live chart unavailable right now ({spec.ticker}) — the lesson stands on
        its own; reload to retry.
      </Typography>
    );
  }

  return (
    <Box>
      <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mb: 1 }}>
        <Chip
          label={`${spec.ticker} · daily · ${spec.period}`}
          size="small"
          sx={{ fontWeight: 600, bgcolor: "rgba(255, 138, 102,0.10)", color: themeColors.clay }}
        />
        {(spec.overlays ?? []).map((o) => (
          <Chip
            key={o}
            label={OVERLAY_STYLE[o].label}
            size="small"
            sx={{
              fontSize: "0.75rem",
              border: `1px solid ${OVERLAY_STYLE[o].color}`,
              color: OVERLAY_STYLE[o].color,
              bgcolor: "transparent",
            }}
          />
        ))}
        {spec.pane && (
          <Chip
            label={spec.pane.toUpperCase()}
            size="small"
            sx={{ fontSize: "0.75rem", color: themeColors.sea, border: `1px solid ${themeColors.sea}`, bgcolor: "transparent" }}
          />
        )}
      </Box>
      {!bars ? (
        <Skeleton variant="rounded" height={380} sx={{ borderRadius: "12px" }} />
      ) : (
        <>
          <Box ref={mainRef} sx={{ width: "100%", height: 380 }} />
          {spec.pane && <Box ref={paneRef} sx={{ width: "100%", height: 140 }} />}
        </>
      )}
      <Typography
        variant="caption"
        sx={{ color: themeColors.textMuted, display: "block", mt: 0.75 }}
      >
        {spec.caption}
      </Typography>
    </Box>
  );
}
