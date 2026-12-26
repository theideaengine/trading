"use client";

import { useEffect, useRef } from "react";
import { Box } from "@mui/material";
import {
  createChart, CandlestickSeries, HistogramSeries,
  ColorType,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { CryptoBar } from "@/lib/services/crypto";

export default function CryptoChart({ bars }: { bars: CryptoBar[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const axisText = "#bccddb";

  // Create the chart once.
  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: 360,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#9db1c2",
      },
      grid: {
        vertLines: { color: "rgba(108, 201, 218, 0.06)" },
        horzLines: { color: "rgba(108, 201, 218, 0.06)" },
      },
      crosshair: { mode: 0 },
      rightPriceScale: { borderColor: "rgba(108, 201, 218, 0.15)" },
      timeScale: {
        borderColor: "rgba(108, 201, 218, 0.15)",
        timeVisible: true,
        secondsVisible: false,
      },
    });
    chartRef.current = chart;

    candleRef.current = chart.addSeries(CandlestickSeries, {
      upColor: "#6ee0c4",
      downColor: "#ff8593",
      borderUpColor: "#6ee0c4",
      borderDownColor: "#ff8593",
      wickUpColor: "#6ee0c4",
      wickDownColor: "#ff8593",
    });

    volRef.current = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volRef.current.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const observer = new ResizeObserver((entries) => {
      chart.applyOptions({ width: entries[0].contentRect.width });
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volRef.current = null;
    };
  }, []);

  // Re-tint the axis text when the theme toggles (canvas can't use CSS vars).
  useEffect(() => {
    chartRef.current?.applyOptions({ layout: { textColor: axisText } });
  }, [axisText]);

  // Replace series data whenever bars change.
  useEffect(() => {
    if (!candleRef.current || !volRef.current) return;
    const candles = bars.map((b) => ({
      time: Math.floor(b.time / 1000) as UTCTimestamp,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
    }));
    const vols = bars.map((b) => ({
      time: Math.floor(b.time / 1000) as UTCTimestamp,
      value: b.volume,
      color: b.close >= b.open ? "rgba(110, 224, 196,0.3)" : "rgba(255, 133, 147,0.3)",
    }));
    candleRef.current.setData(candles);
    volRef.current.setData(vols);
    chartRef.current?.timeScale().fitContent();
  }, [bars]);

  return <Box ref={containerRef} sx={{ width: "100%", height: 360 }} />;
}
