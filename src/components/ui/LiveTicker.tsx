"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Box, Typography, Tooltip, IconButton } from "@mui/material";
import { FiberManualRecord, Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

interface TickerQuote {
  ticker: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  currency: string;
}

const CCY_SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };

function fmtPrice(p: number, ccy: string) {
  const sym = CCY_SYMBOL[ccy] || "";
  return `${sym}${p.toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Auto-refreshing price strip. Polls /api/quote for the given symbols on an
 * interval (default 20s) and shows live price + % change. Data is Yahoo's
 * source (cached ~5 min) - near-real-time, not tick-by-tick.
 */
export default function LiveTicker({
  symbols,
  intervalMs = 20000,
}: {
  symbols: string[];
  intervalMs?: number;
}) {
  const [quotes, setQuotes] = useState<TickerQuote[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const key = symbols.join(",");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const poll = useCallback(async () => {
    if (!symbols.length) return;
    try {
      const res = await fetch(
        `/api/quote?symbols=${encodeURIComponent(symbols.join(","))}`,
      );
      const json = await res.json();
      if (json.success) {
        setQuotes(json.data);
        setError(false);
        // Timestamp is rendered client-side only (avoids hydration mismatch).
        setUpdatedAt(new Date().toLocaleTimeString());
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    setLoading(true);
    poll();
    timer.current = setInterval(poll, intervalMs);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [poll, intervalMs]);

  if (!symbols.length) return null;

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0,
        mb: 3,
        px: 1.5,
        py: 1,
        borderRadius: 2,
        border: "1px solid",
        borderColor: "rgba(255, 138, 102, 0.25)",
        backgroundColor: "rgba(255, 138, 102, 0.04)",
        overflowX: "auto",
        "&::-webkit-scrollbar": { height: 4 },
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          pr: 1.5,
          mr: 1.5,
          borderRight: "1px solid rgba(255, 138, 102, 0.2)",
          flexShrink: 0,
        }}
      >
        <FiberManualRecord
          sx={{
            fontSize: 12,
            color: error ? themeColors.error : themeColors.success,
            animation: error ? "none" : "tickerPulse 1.6s ease-in-out infinite",
            "@keyframes tickerPulse": {
              "0%, 100%": { opacity: 1 },
              "50%": { opacity: 0.3 },
            },
          }}
        />
        <Typography
          variant="caption"
          sx={{
            color: themeColors.textMuted,
            fontWeight: 600,
          }}
        >
          {error ? "Offline" : "Live"}
        </Typography>
      </Box>

      {loading && quotes.length === 0 ? (
        <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
          Loading quotes...
        </Typography>
      ) : (
        <Box sx={{ display: "flex", alignItems: "center", gap: 2.5 }}>
          {quotes.map((q) => {
            const up = q.changePercent >= 0;
            const color = up ? themeColors.success : themeColors.error;
            return (
              <Box
                key={q.ticker}
                sx={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 0.75,
                  flexShrink: 0,
                }}
              >
                <Typography
                  component="span"
                  sx={{ fontWeight: 600, color: themeColors.clayText }}
                >
                  {q.ticker}
                </Typography>
                <Typography
                  component="span"
                  sx={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {fmtPrice(q.price, q.currency)}
                </Typography>
                <Typography
                  component="span"
                  sx={{
                    color,
                    fontWeight: 600,
                    fontSize: "0.8rem",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {up ? "▲" : "▼"} {up ? "+" : ""}
                  {q.changePercent.toFixed(2)}%
                </Typography>
              </Box>
            );
          })}
        </Box>
      )}

      <Box sx={{ flex: 1, minWidth: 8 }} />
      {updatedAt && (
        <Tooltip title="Yahoo data, ~near-real-time.">
          <Typography
            variant="caption"
            sx={{ color: themeColors.textMuted, flexShrink: 0, pl: 1 }}
          >
            {updatedAt}
          </Typography>
        </Tooltip>
      )}
      <Tooltip title="Refresh quotes now">
        <span>
          <IconButton
            size="small"
            aria-label="Refresh quotes"
            onClick={() => {
              setLoading(true);
              poll();
            }}
            disabled={loading}
            sx={{ ml: 0.5, color: themeColors.gold, flexShrink: 0 }}
          >
            <Refresh
              fontSize="small"
              sx={{
                animation: loading
                  ? "tickerSpin 0.8s linear infinite"
                  : "none",
                "@keyframes tickerSpin": {
                  from: { transform: "rotate(0deg)" },
                  to: { transform: "rotate(360deg)" },
                },
              }}
            />
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  );
}
