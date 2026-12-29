"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  TextField,
  Tooltip,
  LinearProgress,
  Alert as MuiAlert,
} from "@mui/material";
import { Bolt, AutoGraph, Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

type SignalAction = "STRONG_BUY" | "BUY" | "HOLD" | "SELL" | "STRONG_SELL";

interface SignalIndicators {
  price: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  trend: "UPTREND" | "DOWNTREND" | "SIDEWAYS";
}

interface Signal {
  ticker: string;
  name: string;
  action: SignalAction;
  score: number;
  confidence: number;
  reasons: string[];
  indicators: SignalIndicators;
  asOf: string | null;
  dataPoints: number;
  currency?: string;
  weeklyTrend?: "UPTREND" | "DOWNTREND" | "SIDEWAYS";
  confluence?: "aligned" | "divergent" | "neutral";
}

interface ScanResult {
  source: string;
  generatedAt: string | null;
  count: number;
  signals: Signal[];
  skipped: { ticker: string; reason: string }[];
}

const SOURCES = [
  { value: "market", label: "Market (first 50)" },
  { value: "watchlist", label: "Watchlists" },
  { value: "portfolio", label: "Portfolio" },
  { value: "all", label: "All" },
  { value: "custom", label: "Custom" },
] as const;

const ACTION_META: Record<
  SignalAction,
  { label: string; color: string; bg: string }
> = {
  STRONG_BUY: {
    label: "Strong Buy",
    color: themeColors.success,
    bg: "rgba(110, 224, 196,0.22)",
  },
  BUY: { label: "Buy", color: themeColors.success, bg: "rgba(110, 224, 196,0.12)" },
  HOLD: { label: "Hold", color: themeColors.textSecondary, bg: "rgba(157, 177, 194,0.18)" },
  SELL: { label: "Sell", color: themeColors.error, bg: "rgba(255, 133, 147,0.12)" },
  STRONG_SELL: {
    label: "Strong Sell",
    color: themeColors.error,
    bg: "rgba(255, 133, 147,0.14)",
  },
};

const TREND_LABEL: Record<SignalIndicators["trend"], string> = {
  UPTREND: "Up",
  DOWNTREND: "Down",
  SIDEWAYS: "Flat",
};

function actionChip(action: SignalAction) {
  const meta = ACTION_META[action];
  return (
    <Chip
      label={meta.label}
      size="small"
      sx={{ backgroundColor: meta.bg, color: meta.color, fontWeight: 600 }}
    />
  );
}

function scoreColor(score: number): string {
  if (score >= 20) return themeColors.success;
  if (score <= -20) return themeColors.error;
  return themeColors.textSecondary;
}

export default function SignalsPage() {
  const [source, setSource] = useState<string>("market");
  const [customTickers, setCustomTickers] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runScan = useCallback(
    async (src: string) => {
      setScanning(true);
      setError(null);
      try {
        const payload: { source: string; tickers?: string[] } = { source: src };
        if (src === "custom") {
          payload.tickers = customTickers
            .split(/[\s,]+/)
            .map((t) => t.trim().toUpperCase())
            .filter(Boolean);
        }
        const res = await fetch("/api/signals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (json.success) setResult(json.data);
        else setError(json.error || "Scan failed");
      } catch {
        setError("Could not reach the server");
      }
      setScanning(false);
    },
    [customTickers],
  );

  const loadLast = useCallback(async () => {
    // If arriving from "Validate in Signals" (?symbol), let that effect own it.
    if (new URLSearchParams(window.location.search).get("symbol")) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch("/api/signals");
      const json = await res.json();
      if (json.success) {
        if (json.data.generatedAt) {
          setResult(json.data);
          if (json.data.source) setSource(json.data.source);
        } else {
          // No cached scan yet → seed the page with a market scan so it is not
          // empty out of the box (the signals scan persists 24h after).
          await runScan("market");
        }
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, [runScan]);

  useEffect(() => {
    loadLast();
  }, [loadLast]);

  // Arriving from the Scanner's "Validate in Signals" → auto-run a custom scan.
  // Read the query param client-side (avoids the useSearchParams prerender
  // Suspense requirement — this only runs in the browser).
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("symbol");
    if (!raw) return;
    const t = raw.toUpperCase().replace(/[^A-Z0-9.]/g, "");
    if (!t) return;
    setSource("custom");
    setCustomTickers(t);
    (async () => {
      setScanning(true);
      setError(null);
      try {
        const res = await fetch("/api/signals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "custom", tickers: [t] }),
        });
        const json = await res.json();
        if (json.success) setResult(json.data);
        else setError(json.error || "Scan failed");
      } catch {
        setError("Could not reach the server");
      }
      setScanning(false);
    })();
  }, []);

  const handleScan = () => runScan(source);

  const counts = result
    ? result.signals.reduce<Record<string, number>>((acc, s) => {
        acc[s.action] = (acc[s.action] || 0) + 1;
        return acc;
      }, {})
    : {};

  return (
    <>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          mb: 3,
          flexWrap: "wrap",
          gap: 2,
        }}
      >
        <Box>
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

              display: "flex",
              alignItems: "center",
              gap: 1,
            }}
          >
            <Bolt sx={{ color: themeColors.gold }} /> Signals
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Ranked technical opportunities across the market, your watchlists
            &amp; holdings
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <ToggleButtonGroup
            value={source}
            exclusive
            size="small"
            onChange={(_, v) => {
              if (!v) return;
              setSource(v);
              // Run immediately on pick (Custom needs tickers typed first, so it
              // waits for the Scan button). Was selection-only = looked dead.
              if (v !== "custom") runScan(v);
            }}
            sx={{
              "& .MuiToggleButton-root": {
                color: themeColors.textSecondary,
                borderColor: themeColors.line,
                textTransform: "none",
              },
              "& .Mui-selected": {
                color: `${themeColors.gold} !important`,
                backgroundColor: "rgba(255, 138, 102,0.12) !important",
              },
            }}
          >
            {SOURCES.map((s) => (
              <ToggleButton key={s.value} value={s.value}>
                {s.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Button
            variant="contained"
            onClick={handleScan}
            disabled={scanning || (source === "custom" && !customTickers.trim())}
            startIcon={scanning ? <CircularProgress size={16} /> : <Refresh />}
          >
            {scanning ? "Scanning…" : "Scan"}
          </Button>
        </Box>
      </Box>

      {source === "custom" && (
        <TextField
          fullWidth
          size="small"
          label="Tickers (comma or space separated)"
          value={customTickers}
          onChange={(e) => setCustomTickers(e.target.value.toUpperCase())}
          placeholder="AAPL MSFT NVDA"
          sx={{ mb: 3 }}
        />
      )}

      {error && (
        <MuiAlert severity="warning" sx={{ mb: 3 }} onClose={() => setError(null)}>
          {error}
        </MuiAlert>
      )}

      <MuiAlert severity="info" variant="outlined" sx={{ mb: 3 }}>
        Research signals derived from price action (trend, RSI, MACD, Bollinger
        Bands). Not financial advice — this tool never places orders.
      </MuiAlert>

      {/* Summary */}
      <Box sx={{ display: "flex", gap: 2, mb: 3, flexWrap: "wrap" }}>
        {(["STRONG_BUY", "BUY", "HOLD", "SELL", "STRONG_SELL"] as SignalAction[]).map(
          (a) => (
            <Card key={a} sx={{ flex: "1 1 140px" }}>
              <CardContent>
                <Typography
                  variant="caption"
                  sx={{
                    color: themeColors.textMuted,
                  }}
                >
                  {ACTION_META[a].label}
                </Typography>
                <Typography
                  variant="h5"
                  sx={{ fontWeight: 600, mt: 0.5, color: ACTION_META[a].color }}
                >
                  {counts[a] || 0}
                </Typography>
              </CardContent>
            </Card>
          ),
        )}
      </Box>

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      ) : result && result.signals.length > 0 ? (
        <Card>
          <CardContent>
            {result.generatedAt && (
              <Typography
                variant="caption"
                sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}
              >
                Last scan: {new Date(result.generatedAt).toLocaleString()} ·{" "}
                {result.count} signal{result.count === 1 ? "" : "s"}
                {result.skipped.length > 0 &&
                  ` · ${result.skipped.length} skipped`}
              </Typography>
            )}
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>Ticker</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>Signal</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      Score
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      Confidence
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      Price
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      RSI
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>Trend</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>MTF</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>Why</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {result.signals.map((s) => (
                    <TableRow key={s.ticker} hover>
                      <TableCell>
                        <Typography sx={{ fontWeight: 600, color: themeColors.gold }}>
                          {s.ticker}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            color: themeColors.textMuted,
                            display: "block",
                            maxWidth: 140,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {s.name}
                        </Typography>
                      </TableCell>
                      <TableCell>{actionChip(s.action)}</TableCell>
                      <TableCell align="right">
                        <Typography sx={{ fontWeight: 600, color: scoreColor(s.score) }}>
                          {s.score > 0 ? "+" : ""}
                          {s.score}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ minWidth: 90 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                          <LinearProgress
                            variant="determinate"
                            value={s.confidence}
                            sx={{
                              flex: 1,
                              height: 6,
                              borderRadius: 3,
                              backgroundColor: "rgba(180, 214, 240,0.05)",
                              "& .MuiLinearProgress-bar": {
                                backgroundColor: themeColors.gold,
                              },
                            }}
                          />
                          <Typography
                            variant="caption"
                            sx={{ color: themeColors.textSecondary }}
                          >
                            {s.confidence}
                          </Typography>
                        </Box>
                      </TableCell>
                      <TableCell align="right">
                        {formatPrice(s.indicators.price, s.currency)}
                      </TableCell>
                      <TableCell align="right">
                        {s.indicators.rsi14 !== null
                          ? s.indicators.rsi14.toFixed(0)
                          : "—"}
                      </TableCell>
                      <TableCell>{TREND_LABEL[s.indicators.trend]}</TableCell>
                      <TableCell>
                        {s.confluence === "aligned" ? (
                          <Tooltip title={`Daily & weekly both ${s.weeklyTrend === "UPTREND" ? "up" : "down"} — higher-timeframe agrees`}>
                            <Chip
                              label={`1D+1W ${s.weeklyTrend === "UPTREND" ? "↑" : "↓"}`}
                              size="small"
                              sx={{
                                height: 20,
                                fontSize: "0.75rem",
                                fontWeight: 600,
                                backgroundColor:
                                  s.weeklyTrend === "UPTREND" ? "rgba(110, 224, 196,0.16)" : "rgba(255, 133, 147,0.16)",
                                color: s.weeklyTrend === "UPTREND" ? themeColors.success : themeColors.error,
                              }}
                            />
                          </Tooltip>
                        ) : s.confluence === "divergent" ? (
                          <Tooltip title={`Daily and weekly disagree (weekly ${TREND_LABEL[s.weeklyTrend ?? "SIDEWAYS"]}) — lower-conviction`}>
                            <Chip
                              label="conflict"
                              size="small"
                              sx={{ height: 20, fontSize: "0.75rem", backgroundColor: "rgba(242, 196, 107,0.16)", color: "#f2c46b" }}
                            />
                          </Tooltip>
                        ) : (
                          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>—</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Tooltip
                          title={
                            <Box component="ul" sx={{ m: 0, pl: 2 }}>
                              {s.reasons.map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </Box>
                          }
                          arrow
                        >
                          <Typography
                            variant="body2"
                            sx={{
                              color: themeColors.textSecondary,
                              maxWidth: 220,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              cursor: "help",
                            }}
                          >
                            {s.reasons[0] || "—"}
                          </Typography>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      ) : (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <AutoGraph sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }} />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            No signals yet
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textMuted, mb: 2 }}>
            Pick a source and run a scan to rank opportunities.
          </Typography>
          <Button
            variant="contained"
            onClick={handleScan}
            disabled={scanning || (source === "custom" && !customTickers.trim())}
            startIcon={scanning ? <CircularProgress size={16} /> : <Bolt />}
          >
            Scan now
          </Button>
        </Box>
      )}
    </>
  );
}
