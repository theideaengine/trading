"use client";

import { useRef, useEffect, useState } from "react";
import { Box, ToggleButtonGroup, ToggleButton } from "@mui/material";
import { createChart, CandlestickSeries, HistogramSeries, ColorType, type IChartApi } from "lightweight-charts";

const PERIODS = ["1M", "3M", "6M", "1Y", "2Y", "5Y"] as const;
type Period = (typeof PERIODS)[number];

const PERIOD_MAP: Record<Period, string> = {
  "1M": "1mo",
  "3M": "3mo",
  "6M": "6mo",
  "1Y": "1y",
  "2Y": "2y",
  "5Y": "5y",
};

export default function CandlestickChart({ ticker }: { ticker: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [period, setPeriod] = useState<Period>("1Y");
  // lightweight-charts draws on canvas and can't resolve CSS vars, so the axis
  // text needs a real per-mode colour.
  const axisText = "#bccddb";

  useEffect(() => {
    if (!containerRef.current) return;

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
      rightPriceScale: { borderColor: "rgba(108, 201, 218, 0.15)" },
      timeScale: { borderColor: "rgba(108, 201, 218, 0.15)" },
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#6ee0c4",
      downColor: "#ff8593",
      borderUpColor: "#6ee0c4",
      borderDownColor: "#ff8593",
      wickUpColor: "#6ee0c4",
      wickDownColor: "#ff8593",
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: "rgba(108, 201, 218, 0.3)",
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    async function loadData() {
      try {
        const res = await fetch(
          `/api/stocks/${ticker}/history?period=${PERIOD_MAP[period]}`,
        );
        const json = await res.json();
        if (!json.success || !json.data) return;

        const candles = json.data.map(
          (d: {
            date: string;
            open: number;
            high: number;
            low: number;
            close: number;
          }) => ({
            time: d.date,
            open: d.open,
            high: d.high,
            low: d.low,
            close: d.close,
          }),
        );

        const volumes = json.data.map(
          (d: {
            date: string;
            close: number;
            open: number;
            volume: number;
          }) => ({
            time: d.date,
            value: d.volume,
            color:
              d.close >= d.open
                ? "rgba(110, 224, 196, 0.3)"
                : "rgba(255, 133, 147, 0.3)",
          }),
        );

        candleSeries.setData(candles);
        volumeSeries.setData(volumes);
        chart.timeScale().fitContent();
      } catch {
        /* silent */
      }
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
  }, [ticker, period, axisText]);

  return (
    <Box>
      <ToggleButtonGroup
        value={period}
        exclusive
        onChange={(_, v) => v && setPeriod(v)}
        size="small"
        sx={{ mb: 1 }}
      >
        {PERIODS.map((p) => (
          <ToggleButton
            key={p}
            value={p}
            sx={{ px: 1.5, py: 0.3, fontSize: "0.75rem" }}
          >
            {p}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Box ref={containerRef} sx={{ width: "100%", height: 400 }} />
    </Box>
  );
}
