"use client";

import { useEffect, useRef } from "react";
import { Box } from "@mui/material";
import { useNonce } from "@/lib/NonceContext";

/* TradingView Advanced Chart — official external-embedding widget.
 * Loads the loader script from s3.tradingview.com which injects an iframe from
 * www.tradingview-widget.com (both are allow-listed in the src/proxy.ts CSP; the
 * loader carries the per-request nonce so the nonce + 'strict-dynamic' policy runs it).
 * This is TradingView's full charting UI + their data — distinct from the
 * first-party lightweight-charts renderer fed by Yahoo. */
interface Props {
  symbol: string;
  height?: number;
  interval?: string;
  studies?: string[];
}

export default function TradingViewChart({
  symbol,
  height = 480,
  interval = "D",
  studies = [],
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const nonce = useNonce();
  // Stable primitive for the effect dep — an inline array prop is a new ref each
  // render and would re-create the widget on every parent render.
  const studiesKey = studies.join("|");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Defence-in-depth: ticker comes from the URL → strip anything that isn't a
    // valid symbol char before it reaches the widget config. No innerHTML used.
    const safeSymbol = symbol.replace(/[^A-Za-z0-9:._-]/g, "").toUpperCase();

    el.replaceChildren(); // reset on (re)mount / symbol change

    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    widget.style.height = "100%";
    widget.style.width = "100%";
    el.appendChild(widget);

    const script = document.createElement("script");
    script.src =
      "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.async = true;
    script.type = "text/javascript";
    if (nonce) script.nonce = nonce;
    // TradingView's loader reads its own config from the script's text node.
    script.text = JSON.stringify({
      autosize: true,
      symbol: safeSymbol,
      interval,
      timezone: "Etc/UTC",
      theme: "dark",
      style: "1",
      locale: "en",
      withdateranges: true,
      allow_symbol_change: true,
      hide_side_toolbar: false,
      details: true,
      studies: studiesKey ? studiesKey.split("|") : [],
      support_host: "https://www.tradingview.com",
    });
    el.appendChild(script);

    return () => {
      el.replaceChildren();
    };
  }, [symbol, interval, studiesKey, nonce]);

  return (
    <Box sx={{ height, width: "100%", borderRadius: "12px", overflow: "hidden" }}>
      <div
        ref={containerRef}
        className="tradingview-widget-container"
        style={{ height: "100%", width: "100%" }}
      />
    </Box>
  );
}
