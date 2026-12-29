"use client";

import { useState } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Button,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert as MuiAlert,
} from "@mui/material";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { History, PlayArrow, Search } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

type StrategyId = "sma_cross" | "rsi_reversal" | "signal";

interface BTTrade {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  returnPct: number;
  bars: number;
}
interface BacktestResult {
  ticker: string;
  period: string;
  currency?: string;
  strategy: StrategyId;
  trades: BTTrade[];
  equity: { date: string; strat: number; hold: number }[];
  diagnostics?: {
    years: number;
    holdMaxDrawdownPct: number;
    lookaheadSafe: boolean;
    warnings: {
      code: string;
      severity: "high" | "medium" | "info";
      message: string;
    }[];
  };
  metrics: {
    totalReturnPct: number;
    buyHoldReturnPct: number;
    cagr: number;
    trades: number;
    winRate: number;
    avgWinPct: number;
    avgLossPct: number;
    profitFactor: number | null;
    expectancyPct: number;
    maxDrawdownPct: number;
    exposurePct: number;
  };
}

const STRATEGIES: { id: StrategyId; label: string; desc: string }[] = [
  { id: "sma_cross", label: "SMA Cross", desc: "Long while fast SMA > slow SMA" },
  { id: "rsi_reversal", label: "RSI Reversal", desc: "Buy oversold RSI, exit on strength" },
  { id: "signal", label: "Signal Engine", desc: "The app's composite signal (BUY/STRONG_BUY)" },
];

// One-click backtest presets — fill the config and run immediately.
const PRESETS: {
  label: string;
  cfg: {
    ticker: string;
    strategy: StrategyId;
    period: string;
    fast?: string;
    slow?: string;
    rsiBuy?: string;
    rsiExit?: string;
  };
}[] = [
  { label: "AAPL · SMA 50/200 · 2Y", cfg: { ticker: "AAPL", strategy: "sma_cross", period: "2y", fast: "50", slow: "200" } },
  { label: "NVDA · SMA 20/50 · 2Y", cfg: { ticker: "NVDA", strategy: "sma_cross", period: "2y", fast: "20", slow: "50" } },
  { label: "TSLA · RSI reversal · 2Y", cfg: { ticker: "TSLA", strategy: "rsi_reversal", period: "2y", rsiBuy: "30", rsiExit: "60" } },
  { label: "MSFT · Signal engine · 5Y", cfg: { ticker: "MSFT", strategy: "signal", period: "5y" } },
];

const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
const col = (n: number) =>
  n > 0 ? themeColors.success : n < 0 ? themeColors.error : themeColors.textSecondary;

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Card sx={{ flex: "1 1 130px", minWidth: 120 }}>
      <CardContent>
        <Typography sx={{ color: themeColors.textMuted, fontWeight: 600, fontSize: "0.8125rem" }}>
          {label}
        </Typography>
        <Typography sx={{ fontWeight: 600, fontSize: "1.25rem", color: color ?? themeColors.ink, lineHeight: 1.25 }}>
          {value}
        </Typography>
      </CardContent>
    </Card>
  );
}

export default function BacktestPage() {
  const [ticker, setTicker] = useState("AAPL");
  const [strategy, setStrategy] = useState<StrategyId>("sma_cross");
  const [period, setPeriod] = useState("2y");
  const [fast, setFast] = useState("50");
  const [slow, setSlow] = useState("200");
  const [rsiBuy, setRsiBuy] = useState("30");
  const [rsiExit, setRsiExit] = useState("60");
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // runWith takes explicit values so presets can fill-and-run in one click
  // without waiting on async setState. run() uses the current form state.
  const runWith = async (cfg: {
    ticker: string;
    strategy: StrategyId;
    period: string;
    fast?: string;
    slow?: string;
    rsiBuy?: string;
    rsiExit?: string;
  }) => {
    if (!cfg.ticker.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const params =
        cfg.strategy === "sma_cross"
          ? { fast: Number(cfg.fast ?? fast), slow: Number(cfg.slow ?? slow) }
          : cfg.strategy === "rsi_reversal"
            ? { rsiBuy: Number(cfg.rsiBuy ?? rsiBuy), rsiExit: Number(cfg.rsiExit ?? rsiExit) }
            : {};
      const res = await fetch("/api/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker: cfg.ticker.trim().toUpperCase(), strategy: cfg.strategy, period: cfg.period, params }),
      });
      const json = await res.json();
      if (json.success) setResult(json.data);
      else {
        setResult(null);
        setError(json.error || "Backtest failed");
      }
    } catch {
      setError("Could not reach the server");
    }
    setLoading(false);
  };

  const run = () => runWith({ ticker, strategy, period, fast, slow, rsiBuy, rsiExit });

  const applyPreset = (cfg: (typeof PRESETS)[number]["cfg"]) => {
    setTicker(cfg.ticker);
    setStrategy(cfg.strategy);
    setPeriod(cfg.period);
    if (cfg.fast) setFast(cfg.fast);
    if (cfg.slow) setSlow(cfg.slow);
    if (cfg.rsiBuy) setRsiBuy(cfg.rsiBuy);
    if (cfg.rsiExit) setRsiExit(cfg.rsiExit);
    runWith(cfg);
  };

  const m = result?.metrics;
  // Sample the equity curve so the chart stays light.
  const equitySampled = result
    ? result.equity.filter((_, i) => i % Math.ceil(result.equity.length / 220) === 0 || i === result.equity.length - 1)
    : [];

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <History sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography variant="h4" sx={{ fontWeight: 600, fontFamily: "var(--font-display)", color: "var(--ink)" }}>
            Backtest
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Does the edge hold up? Replay a strategy on history (no look-ahead) vs
          buy &amp; hold. Ignores slippage/fees/dividends. Research, not advice.
        </Typography>
      </Box>
      {/* Quick presets */}
      <Box sx={{ display: "flex", gap: 0.75, mb: 2, flexWrap: "wrap", alignItems: "center" }}>
        <Typography variant="caption" sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
          Presets:
        </Typography>
        {PRESETS.map((p) => (
          <Chip
            key={p.label}
            label={p.label}
            size="small"
            onClick={() => applyPreset(p.cfg)}
            disabled={loading}
            sx={{ cursor: "pointer", fontWeight: 600, bgcolor: "rgba(255, 138, 102,0.10)", color: themeColors.gold }}
          />
        ))}
      </Box>
      {/* Controls */}
      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center" }}>
          <TextField
            size="small"
            label="Ticker"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === "Enter") run(); }}
            sx={{ width: 130 }}
            slotProps={{ input: { startAdornment: <Search sx={{ fontSize: 18, color: themeColors.gold, mr: 0.5 }} /> } }}
          />
          <FormControl size="small" sx={{ minWidth: 170 }}>
            <InputLabel>Strategy</InputLabel>
            <Select value={strategy} label="Strategy" onChange={(e) => setStrategy(e.target.value as StrategyId)}>
              {STRATEGIES.map((s) => (
                <MenuItem key={s.id} value={s.id}>{s.label}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 90 }}>
            <InputLabel>Period</InputLabel>
            <Select value={period} label="Period" onChange={(e) => setPeriod(e.target.value)}>
              <MenuItem value="1y">1Y</MenuItem>
              <MenuItem value="2y">2Y</MenuItem>
              <MenuItem value="5y">5Y</MenuItem>
            </Select>
          </FormControl>
          {strategy === "sma_cross" && (
            <>
              <TextField size="small" label="Fast SMA" value={fast} onChange={(e) => setFast(e.target.value.replace(/[^0-9]/g, ""))} sx={{ width: 100 }} />
              <TextField size="small" label="Slow SMA" value={slow} onChange={(e) => setSlow(e.target.value.replace(/[^0-9]/g, ""))} sx={{ width: 100 }} />
            </>
          )}
          {strategy === "rsi_reversal" && (
            <>
              <TextField size="small" label="RSI Buy <" value={rsiBuy} onChange={(e) => setRsiBuy(e.target.value.replace(/[^0-9]/g, ""))} sx={{ width: 100 }} />
              <TextField size="small" label="RSI Exit >" value={rsiExit} onChange={(e) => setRsiExit(e.target.value.replace(/[^0-9]/g, ""))} sx={{ width: 100 }} />
            </>
          )}
          <Button variant="contained" onClick={run} disabled={loading} startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <PlayArrow />}>
            {loading ? "Running…" : "Run backtest"}
          </Button>
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            {STRATEGIES.find((s) => s.id === strategy)?.desc}
          </Typography>
        </CardContent>
      </Card>
      {error && <MuiAlert severity="warning" sx={{ mb: 3 }} onClose={() => setError(null)}>{error}</MuiAlert>}
      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}><CircularProgress sx={{ color: themeColors.gold }} /></Box>
      ) : result && m ? (
        <>
          {/* Headline: strategy vs buy & hold */}
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
            <Stat label="Strategy return" value={pct(m.totalReturnPct)} color={col(m.totalReturnPct)} />
            <Stat label="Buy & hold" value={pct(m.buyHoldReturnPct)} color={col(m.buyHoldReturnPct)} />
            <Stat label="CAGR" value={pct(m.cagr)} color={col(m.cagr)} />
            <Stat label="Max drawdown" value={`-${m.maxDrawdownPct.toFixed(1)}%`} color={themeColors.error} />
            <Stat label="Win rate" value={`${m.winRate.toFixed(0)}%`} />
            <Stat label="Profit factor" value={m.profitFactor == null ? "∞" : m.profitFactor.toFixed(2)} color={(m.profitFactor ?? 0) >= 1.5 ? themeColors.success : undefined} />
            <Stat label="Expectancy / trade" value={pct(m.expectancyPct)} color={col(m.expectancyPct)} />
            <Stat label="Trades" value={String(m.trades)} />
            <Stat label="Exposure" value={`${m.exposurePct.toFixed(0)}%`} />
          </Box>

          {/* Trust the number? Sample-quality and look-ahead checks come BEFORE
              the verdict — a great-looking result on 8 months of data is the
              thing this panel exists to stop. */}
          {result.diagnostics && (
            <Box sx={{ mb: 3 }}>
              {!result.diagnostics.lookaheadSafe && (
                <MuiAlert severity="error" sx={{ mb: 1 }}>
                  <strong>Look-ahead detected.</strong> A decision changed when future
                  bars were removed. Every metric above is invalid — do not act on it.
                </MuiAlert>
              )}
              {result.diagnostics.warnings
                .filter((w) => w.code !== "LOOKAHEAD_SUSPECTED")
                .map((w) => (
                  <MuiAlert
                    key={w.code}
                    severity={
                      w.severity === "high"
                        ? "warning"
                        : w.severity === "medium"
                          ? "info"
                          : "success"
                    }
                    sx={{ mb: 1, py: 0.25 }}
                  >
                    {w.message}
                  </MuiAlert>
                ))}
              <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                Sample: {result.diagnostics.years.toFixed(1)} years · buy &amp; hold
                worst fall {result.diagnostics.holdMaxDrawdownPct.toFixed(1)}% ·
                look-ahead check {result.diagnostics.lookaheadSafe ? "passed" : "FAILED"}
              </Typography>
            </Box>
          )}

          {m.totalReturnPct >= m.buyHoldReturnPct ? (
            <MuiAlert severity="success" sx={{ mb: 3 }}>
              {result.ticker}: this strategy beat buy &amp; hold over {result.period} ({pct(m.totalReturnPct)} vs {pct(m.buyHoldReturnPct)}) — with {m.exposurePct.toFixed(0)}% market exposure.
            </MuiAlert>
          ) : (
            <MuiAlert severity="info" sx={{ mb: 3 }}>
              {result.ticker}: buy &amp; hold won over {result.period} ({pct(m.buyHoldReturnPct)} vs {pct(m.totalReturnPct)}). The edge isn&apos;t there for this name/params — that&apos;s exactly what a backtest is for.
            </MuiAlert>
          )}

          {/* Equity curve */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography sx={{ fontWeight: 600, mb: 1 }}>Equity curve (growth of $1)</Typography>
              <Box sx={{ height: 320 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={equitySampled}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(180, 214, 240,0.08)" />
                    <XAxis dataKey="date" tick={{ fill: themeColors.textMuted, fontSize: 12 }} minTickGap={50} />
                    <YAxis tick={{ fill: themeColors.textMuted, fontSize: 12 }} width={44} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{ background: "#143650", border: "1px solid rgba(255, 138, 102,0.3)", borderRadius: 8 }}
                      formatter={(v) => Number(v ?? 0).toFixed(3)}
                    />
                    <Legend />
                    <Line type="monotone" dataKey="strat" name="Strategy" stroke={themeColors.gold} dot={false} strokeWidth={2} />
                    <Line type="monotone" dataKey="hold" name="Buy & hold" stroke={themeColors.textMuted} dot={false} strokeWidth={1.5} strokeDasharray="4 3" />
                  </LineChart>
                </ResponsiveContainer>
              </Box>
            </CardContent>
          </Card>

          {/* Trades */}
          <Card>
            <CardContent>
              <Typography sx={{ fontWeight: 600, mb: 1 }}>Trades ({result.trades.length})</Typography>
              <TableContainer sx={{ maxHeight: 420 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ color: themeColors.textMuted }}>Entry</TableCell>
                      <TableCell align="right" sx={{ color: themeColors.textMuted }}>Entry $</TableCell>
                      <TableCell sx={{ color: themeColors.textMuted }}>Exit</TableCell>
                      <TableCell align="right" sx={{ color: themeColors.textMuted }}>Exit $</TableCell>
                      <TableCell align="right" sx={{ color: themeColors.textMuted }}>Return</TableCell>
                      <TableCell align="right" sx={{ color: themeColors.textMuted }}>Bars</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {result.trades.map((t, i) => (
                      <TableRow key={i} hover>
                        <TableCell>{t.entryDate}</TableCell>
                        <TableCell align="right">{formatPrice(t.entryPrice, result.currency)}</TableCell>
                        <TableCell>{t.exitDate}</TableCell>
                        <TableCell align="right">{formatPrice(t.exitPrice, result.currency)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, color: col(t.returnPct) }}>{pct(t.returnPct)}</TableCell>
                        <TableCell align="right" sx={{ color: themeColors.textSecondary }}>{t.bars}</TableCell>
                      </TableRow>
                    ))}
                    {result.trades.length === 0 && (
                      <TableRow><TableCell colSpan={6} sx={{ textAlign: "center", py: 3, color: themeColors.textMuted }}>No trades triggered for these params.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </>
      ) : (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <History sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }} />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>Pick a ticker + strategy and run a backtest</Typography>
        </Box>
      )}
    </>
  );
}
