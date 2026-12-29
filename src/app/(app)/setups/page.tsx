"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  Button,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
} from "@mui/material";
import { Insights, TrendingUp, TrendingDown, Remove } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

interface Setup {
  key: string;
  label: string;
  bias: "bullish" | "bearish" | "neutral";
  detail: string;
}
interface SetupResult {
  ticker: string;
  name: string;
  price: number | null;
  changePercent: number | null;
  asOf: string | null;
  currency?: string;
  setups: Setup[];
}
interface ScanResult {
  source: string;
  generatedAt: string | null;
  count: number;
  results: SetupResult[];
  skipped: { ticker: string; reason: string }[];
}

const biasColor = (b: string) =>
  b === "bullish"
    ? themeColors.success
    : b === "bearish"
      ? themeColors.error
      : themeColors.warning;
const biasBg = (b: string) =>
  b === "bullish"
    ? "rgba(110, 224, 196,0.10)"
    : b === "bearish"
      ? "rgba(255, 133, 147,0.10)"
      : "rgba(242, 196, 107,0.12)";

export default function SetupsPage() {
  const router = useRouter();
  const [source, setSource] = useState<
    "market" | "watchlist" | "portfolio" | "all"
  >("market");
  const [data, setData] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const runScan = useCallback(async (src: string) => {
    setScanning(true);
    setErr(null);
    try {
      const res = await fetch("/api/setups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: src }),
      });
      const json = await res.json();
      if (json.success) setData(json.data);
      else setErr(json.error || "Scan failed.");
    } catch {
      setErr("Scan failed — try again.");
    }
    setScanning(false);
  }, []);

  // Load last cached scan; if there is none, seed with a market scan so the
  // page isn't empty out of the box (the scan persists 24h after).
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/setups");
        const json = await res.json();
        if (json.success) {
          if (json.data.generatedAt) {
            setData(json.data);
            if (json.data.source) setSource(json.data.source);
          } else {
            await runScan("market");
          }
        }
      } catch {
        /* silent */
      }
    })();
  }, [runScan]);

  const withSetups = data?.results.filter((r) => r.setups.length > 0) ?? [];

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Insights sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Setups
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Mechanical chart setups across the market, your watchlist &amp;
          portfolio — pullbacks, breakouts, RSI reversals, MA crosses. Research,
          not advice.
        </Typography>
      </Box>

      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 2,
          mb: 3,
          flexWrap: "wrap",
        }}
      >
        <ToggleButtonGroup
          size="small"
          value={source}
          exclusive
          onChange={(_, v) => v && setSource(v)}
        >
          <ToggleButton value="market">Market (first 50)</ToggleButton>
          <ToggleButton value="watchlist">Watchlist</ToggleButton>
          <ToggleButton value="portfolio">Portfolio</ToggleButton>
          <ToggleButton value="all">All</ToggleButton>
        </ToggleButtonGroup>
        <Button
          variant="contained"
          onClick={() => runScan(source)}
          disabled={scanning}
          startIcon={
            scanning ? <CircularProgress size={16} color="inherit" /> : <Insights />
          }
        >
          {scanning ? "Scanning…" : "Scan setups"}
        </Button>
        {data?.generatedAt && (
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            {withSetups.length} with setups ·{" "}
            {data.results.length} scanned ·{" "}
            {new Date(data.generatedAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Typography>
        )}
      </Box>

      {err && (
        <Typography sx={{ color: themeColors.error, mb: 2 }}>{err}</Typography>
      )}

      {scanning && !data?.generatedAt ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      ) : !data?.generatedAt && !scanning ? (
        <Card>
          <CardContent sx={{ textAlign: "center", py: 5 }}>
            <Typography sx={{ color: themeColors.textMuted }}>
              Pick a source and hit <b>Scan setups</b> to flag chart patterns
              across those tickers.
            </Typography>
          </CardContent>
        </Card>
      ) : withSetups.length === 0 && data?.generatedAt ? (
        <Card>
          <CardContent sx={{ textAlign: "center", py: 5 }}>
            <Typography sx={{ color: themeColors.textMuted }}>
              No setups firing in {data.results.length} scanned tickers right now.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {withSetups.map((r) => {
            const up = (r.changePercent ?? 0) >= 0;
            return (
              <Card key={r.ticker}>
                <CardContent>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      mb: 1.5,
                      flexWrap: "wrap",
                    }}
                  >
                    <Typography
                      onClick={() => router.push(`/stock/${r.ticker}`)}
                      sx={{
                        fontWeight: 600,
                        fontSize: "1.15rem",
                        color: themeColors.clay,
                        cursor: "pointer",
                      }}
                    >
                      {r.ticker}
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{
                        color: themeColors.textMuted,
                        flexGrow: 1,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        maxWidth: 220,
                      }}
                    >
                      {r.name}
                    </Typography>
                    {r.price != null && (
                      <Typography sx={{ fontWeight: 600 }}>
                        {formatPrice(r.price, r.currency)}
                      </Typography>
                    )}
                    {r.changePercent != null && (
                      <Typography
                        sx={{
                          fontWeight: 600,
                          color: up ? themeColors.success : themeColors.error,
                        }}
                      >
                        {up ? "+" : ""}
                        {r.changePercent.toFixed(2)}%
                      </Typography>
                    )}
                  </Box>
                  <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                    {r.setups.map((s) => (
                      <Tooltip key={s.key} title={s.detail} arrow>
                        <Chip
                          icon={
                            s.bias === "bullish" ? (
                              <TrendingUp sx={{ fontSize: 16, color: `${biasColor(s.bias)} !important` }} />
                            ) : s.bias === "bearish" ? (
                              <TrendingDown sx={{ fontSize: 16, color: `${biasColor(s.bias)} !important` }} />
                            ) : (
                              <Remove sx={{ fontSize: 16, color: `${biasColor(s.bias)} !important` }} />
                            )
                          }
                          label={s.label}
                          sx={{
                            bgcolor: biasBg(s.bias),
                            color: biasColor(s.bias),
                            fontWeight: 600,
                            border: "none",
                          }}
                        />
                      </Tooltip>
                    ))}
                  </Box>
                </CardContent>
              </Card>
            );
          })}
        </Box>
      )}
    </>
  );
}
