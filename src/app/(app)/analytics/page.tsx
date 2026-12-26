"use client";

import { useState } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  CircularProgress,
  Chip,
  Alert,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Insights } from "@mui/icons-material";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { themeColors } from "@/lib/theme-constants";

interface PortfolioStats {
  return: number;
  volatility: number;
  sharpe: number;
  weights?: Record<string, number>;
}
interface OptResult {
  tickers: string[];
  maxSharpe: PortfolioStats & { weights: Record<string, number> };
  minVolatility: PortfolioStats & { weights: Record<string, number> };
  equalWeight: PortfolioStats;
  frontier: Array<{ return: number; volatility: number }>;
  method: string;
}

function StatCard({
  title,
  stats,
  highlight,
}: {
  title: string;
  stats: PortfolioStats;
  highlight?: boolean;
}) {
  return (
    <Card>
      <CardContent>
        <Typography sx={{ color: themeColors.gold, fontWeight: 600, mb: 1 }}>
          {title}
        </Typography>
        <Box sx={{ display: "flex", gap: 3, mb: stats.weights ? 1.5 : 0 }}>
          <Box>
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              Return
            </Typography>
            <Typography
              sx={{ color: themeColors.success, fontWeight: 600 }}
            >
              {stats.return.toFixed(2)}%
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              Volatility
            </Typography>
            <Typography sx={{ color: themeColors.textPrimary, fontWeight: 600 }}>
              {stats.volatility.toFixed(2)}%
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              Sharpe
            </Typography>
            <Typography
              sx={{
                color: highlight ? themeColors.gold : themeColors.textPrimary,
                fontWeight: 600,
              }}
            >
              {stats.sharpe.toFixed(3)}
            </Typography>
          </Box>
        </Box>
        {stats.weights && (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
            {Object.entries(stats.weights)
              .filter(([, w]) => w > 0.5)
              .sort((a, b) => b[1] - a[1])
              .map(([t, w]) => (
                <Chip
                  key={t}
                  size="small"
                  label={`${t} ${w.toFixed(1)}%`}
                  variant="outlined"
                  sx={{ fontSize: "0.75rem", borderColor: "rgba(255, 138, 102,0.3)" }}
                />
              ))}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

export default function AnalyticsPage() {
  // One-click ticker baskets to optimize (well-known baskets).
  const TICKER_PRESETS = [
    { label: "Chip makers", tickers: "NVDA, AMD, AVGO, QCOM, INTC" },
    { label: "Mega Tech", tickers: "AAPL, MSFT, GOOGL, AMZN, META" },
    { label: "Magnificent 7", tickers: "AAPL, MSFT, GOOGL, AMZN, META, NVDA, TSLA" },
    { label: "Swing 8", tickers: "NVDA, AMD, TSLA, AAPL, MSFT, META, AMZN, GOOGL" },
  ];

  const [tickersInput, setTickersInput] = useState("AAPL, MSFT, GOOGL, NVDA");
  const [result, setResult] = useState<OptResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // runWith takes the raw string so a preset can fill-and-run in one click.
  const runWith = async (raw: string) => {
    const tickers = raw
      .split(/[,\s]+/)
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean);
    if (tickers.length < 2) {
      setError("Enter at least 2 tickers.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/analytics/optimization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tickers, period: "2y" }),
      });
      const json = await res.json();
      if (json.success) setResult(json.data);
      else setError(json.error || "Optimization failed");
    } catch {
      setError("Network error");
    }
    setLoading(false);
  };

  const run = () => runWith(tickersInput);

  const applyPreset = (str: string) => {
    setTickersInput(str);
    runWith(str);
  };

  const frontierPoints = result?.frontier ?? [];
  const markers = result
    ? [
        {
          volatility: result.maxSharpe.volatility,
          return: result.maxSharpe.return,
          label: "Max Sharpe",
        },
        {
          volatility: result.minVolatility.volatility,
          return: result.minVolatility.return,
          label: "Min Vol",
        },
      ]
    : [];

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
            Portfolio Analytics
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Mean-variance optimization &amp; the efficient frontier
        </Typography>
      </Box>

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
            <TextField
              size="small"
              fullWidth
              label="Tickers (comma or space separated)"
              value={tickersInput}
              onChange={(e) => setTickersInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && run()}
            />
            <Button
              variant="contained"
              onClick={run}
              disabled={loading}
              sx={{ minWidth: 120 }}
            >
              {loading ? (
                <CircularProgress size={20} sx={{ color: "#071b2b" }} />
              ) : (
                "Optimize"
              )}
            </Button>
          </Box>
          <Box sx={{ display: "flex", gap: 0.75, mt: 1.5, flexWrap: "wrap", alignItems: "center" }}>
            <Typography variant="caption" sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
              Presets:
            </Typography>
            {TICKER_PRESETS.map((p) => (
              <Chip
                key={p.label}
                label={p.label}
                size="small"
                onClick={() => applyPreset(p.tickers)}
                disabled={loading}
                sx={{ cursor: "pointer", fontWeight: 600, bgcolor: "rgba(255, 138, 102,0.10)", color: themeColors.gold }}
              />
            ))}
          </Box>
          {error && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
        </CardContent>
      </Card>

      {result && (
        <>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, md: 4 }}>
              <StatCard
                title="Max Sharpe"
                stats={result.maxSharpe}
                highlight
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <StatCard title="Min Volatility" stats={result.minVolatility} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <StatCard title="Equal Weight" stats={result.equalWeight} />
            </Grid>
          </Grid>

          <Card>
            <CardContent>
              <Typography sx={{ color: themeColors.gold, fontWeight: 600, mb: 1 }}>
                Efficient Frontier
              </Typography>
              <Box sx={{ height: 360 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart
                    margin={{ top: 10, right: 20, bottom: 30, left: 10 }}
                  >
                    <CartesianGrid stroke="rgba(180, 214, 240, 0.06)" />
                    <XAxis
                      type="number"
                      dataKey="volatility"
                      name="Volatility"
                      unit="%"
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      label={{
                        value: "Volatility (%)",
                        position: "insideBottom",
                        offset: -15,
                        fill: themeColors.textMuted,
                      }}
                    />
                    <YAxis
                      type="number"
                      dataKey="return"
                      name="Return"
                      unit="%"
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      label={{
                        value: "Return (%)",
                        angle: -90,
                        position: "insideLeft",
                        fill: themeColors.textMuted,
                      }}
                    />
                    <Tooltip
                      contentStyle={{
                        background: themeColors.navyLight,
                        border: "1px solid rgba(255, 138, 102, 0.3)",
                        borderRadius: 8,
                        color: themeColors.textPrimary,
                      }}
                    />
                    <Scatter
                      name="Frontier"
                      data={frontierPoints}
                      fill={themeColors.accentBlue}
                      line
                    />
                    <Scatter
                      name="Optimal"
                      data={markers}
                      fill={themeColors.gold}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </Box>
              <Typography
                variant="caption"
                sx={{ color: themeColors.textMuted }}
              >
                Method: {result.method}
              </Typography>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
