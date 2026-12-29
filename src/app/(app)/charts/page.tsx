"use client";

import { useState, useEffect, useRef } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Chip,
  InputAdornment,
} from "@mui/material";
import { CandlestickChart, Search } from "@mui/icons-material";
import TradingViewChart from "@/components/charts/TradingViewChart";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

// Quick-picks: stocks use bare tickers; crypto needs an exchange prefix for
// TradingView. The widget's own symbol search also works once it's open.
const QUICK = [
  "SPY",
  "QQQ",
  "AAPL",
  "NVDA",
  "TSLA",
  "META",
  "AMD",
  "BINANCE:BTCUSDT",
  "BINANCE:ETHUSDT",
];

interface LiveQuote {
  price: number;
  change: number;
  changePercent: number;
  name: string;
  currency: string;
}

export default function ChartsPage() {
  const [symbol, setSymbol] = useState("SPY");
  const [input, setInput] = useState("");
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const apply = (raw: string) => {
    const s = raw.trim().toUpperCase().replace(/[^A-Z0-9:._-]/g, "");
    if (s) setSymbol(s);
  };

  // App's own live quote (Yahoo) for the header — this tracks the broker far
  // more closely than the embedded TradingView chart, which can lag ~15 min.
  // Crypto pairs (BINANCE:...) are skipped — the stock quote API can't price them.
  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    setQuote(null);
    setQuoteFailed(false);
    if (symbol.includes(":")) return;
    let alive = true;
    const fetchQuote = async () => {
      try {
        const res = await fetch(`/api/quote/${encodeURIComponent(symbol)}`);
        const json = await res.json();
        if (alive && !json.success) setQuoteFailed(true);
        if (alive && json.success) {
          setQuoteFailed(false);
          setQuote({
            price: json.data.price,
            change: json.data.change,
            changePercent: json.data.changePercent,
            name: json.data.name,
            currency: json.data.currency,
          });
        }
      } catch {
        if (alive) setQuoteFailed(true);
      }
    };
    fetchQuote();
    timer.current = setInterval(fetchQuote, 30_000);
    return () => {
      alive = false;
      if (timer.current) clearInterval(timer.current);
    };
  }, [symbol]);

  return (
    <>
      <Box sx={{ mb: 2 }}>
        <Typography
          variant="h4"
          sx={{
            fontWeight: 600,
            fontFamily: "var(--font-display)",
            color: "var(--ink)",

            display: "flex",
            alignItems: "center",
            gap: 1,
          }}
        >
          <CandlestickChart sx={{ color: themeColors.gold }} /> Charts
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          TradingView chart. Type a ticker, or a pair like BINANCE:BTCUSDT.
        </Typography>
      </Box>

      <Card sx={{ mb: 2 }}>
        <CardContent sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
          <TextField
            size="small"
            label="Symbol"
            placeholder="e.g. AAPL or BINANCE:BTCUSDT"
            value={input}
            onChange={(e) => setInput(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply(input);
            }}
            sx={{ width: 280 }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Search sx={{ color: themeColors.gold, fontSize: 18 }} />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
            {QUICK.map((q) => (
              <Chip
                key={q}
                label={q.replace("BINANCE:", "")}
                size="small"
                onClick={() => apply(q)}
                sx={{
                  cursor: "pointer",
                  fontWeight: 600,
                  backgroundColor:
                    symbol === q ? "rgba(255, 138, 102,0.15)" : "rgba(180, 214, 240,0.05)",
                  color: symbol === q ? themeColors.gold : themeColors.textSecondary,
                }}
              />
            ))}
          </Box>
          <Box sx={{ flexGrow: 1 }} />
          {quote ? (
            <Box sx={{ textAlign: "right" }}>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, justifyContent: "flex-end" }}>
                <Typography sx={{ fontWeight: 600, fontSize: "1.25rem" }}>
                  {formatPrice(quote.price, quote.currency)}
                </Typography>
                <Typography
                  sx={{
                    fontWeight: 600,
                    color: quote.change >= 0 ? themeColors.success : themeColors.error,
                  }}
                >
                  {quote.change >= 0 ? "+" : ""}
                  {quote.change.toFixed(2)} ({quote.changePercent >= 0 ? "+" : ""}
                  {quote.changePercent.toFixed(2)}%)
                </Typography>
              </Box>
              <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                {symbol} · live quote · refreshes every 30 seconds
              </Typography>
            </Box>
          ) : (
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              Showing: <b style={{ color: themeColors.gold }}>{symbol}</b>
              {quoteFailed ? " · quote unavailable" : ""}
            </Typography>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: 1.5, "&:last-child": { pb: 1.5 } }}>
          <TradingViewChart
            symbol={symbol}
            height={720}
            interval="5"
            studies={["VWAP@tv-basicstudies", "MACD@tv-basicstudies"]}
          />
          <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mt: 1 }}>
            Note: the TradingView chart uses TradingView&apos;s free data feed,
            which can lag ~15 min on US stocks. The live quote above (app data)
            tracks your broker — trust that number for the current price.
          </Typography>
        </CardContent>
      </Card>
    </>
  );
}
