"use client";

import { useRef, useEffect } from "react";
import { Box, Typography } from "@mui/material";
import { createChart, LineSeries, ColorType, type IChartApi } from "lightweight-charts";
import { themeColors } from "@/lib/theme-constants";

const LINE_COLORS = ["#ff8a66", "#6cc9da", "#f2c46b"];

export default function ComparisonChart({ tickers }: { tickers: string[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  // canvas can't resolve CSS vars — give the axis a real per-mode colour.
  const axisText = "#bccddb";

  useEffect(() => {
    if (!containerRef.current || tickers.length === 0) return;

    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: 400,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: axisText,
      },
      grid: {
        vertLines: { color: "rgba(108, 201, 218, 0.06)" },
        horzLines: { color: "rgba(108, 201, 218, 0.06)" },
      },
      crosshair: { mode: 0 },
      rightPriceScale: {
        borderColor: "rgba(108, 201, 218, 0.15)",
      },
      timeScale: { borderColor: "rgba(108, 201, 218, 0.15)" },
    });

    chartRef.current = chart;

    async function loadData() {
      for (let i = 0; i < tickers.length; i++) {
        try {
          const res = await fetch(
            `/api/stocks/${tickers[i]}/history?period=1y`,
          );
          const json = await res.json();
          if (!json.success || !json.data || json.data.length === 0) continue;

          const firstPrice = json.data[0].close;
          if (!firstPrice || firstPrice === 0) continue;

          const normalized = json.data.map(
            (d: { date: string; close: number }) => ({
              time: d.date,
              value: (d.close / firstPrice - 1) * 100,
            }),
          );

          const series = chart.addSeries(LineSeries, {
            color: LINE_COLORS[i % LINE_COLORS.length],
            lineWidth: 2,
            title: tickers[i],
          });
          series.setData(normalized);
        } catch {
          /* silent */
        }
      }
      chart.timeScale().fitContent();
    }

    loadData();

    const observer = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect;
      chart.applyOptions({ width });
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [tickers, axisText]);

  return (
    <Box>
      <Typography
        variant="caption"
        sx={{ color: themeColors.textMuted, mb: 1, display: "block" }}
      >
        1-Year Performance (% Change)
      </Typography>
      <Box ref={containerRef} sx={{ width: "100%", height: 400 }} />
    </Box>
  );
}
