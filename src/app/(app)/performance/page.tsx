"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Button,
  Alert,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  TrendingUp,
  TrendingDown,
  ShowChart,
  CameraAlt,
} from "@mui/icons-material";
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { themeColors } from "@/lib/theme-constants";
import { ReturnsAndFlows, type MwrView, type TwrView } from "./components/ReturnsAndFlows";

type Period = "1M" | "3M" | "6M" | "1Y" | "YTD" | "ALL";

interface PerformanceData {
  /** Currency of the values in the history: the base currency. */
  valueCurrency?: string;
  /** Tickers left out of the curve because their currency has no exchange rate. */
  excluded?: string[];
  totalReturn: number;
  /** null while the period is too short to annualise */
  annualizedReturn: number | null;
  /** S&P 500 (SPY) price return in the base currency; null without an exchange rate or a value history. */
  benchmarkReturn: number | null;
  /** The portfolio's return minus that: plain excess return. */
  alpha: number | null;
  maxDrawdown: number;
  maxDrawdownDate: string | null;
  /** null while there are too few daily returns in the period */
  volatility: number | null;
  sharpeRatio: number | null;
  performanceHistory: Array<{
    date: string;
    portfolioValue: number;
    portfolioCumReturn: number;
    benchmarkCumReturn: number | null;
  }>;
  drawdownHistory: Array<{
    date: string;
    drawdown: number;
  }>;
  monthlyReturns: Array<{
    year: number;
    month: number;
    return: number;
  }>;
  mwr: MwrView;
  twr: TwrView;
  flowsUsed: number;
  /** Why this portfolio gets no daily snapshot at the moment. */
  snapshotNote?: string | null;
}

interface Portfolio {
  id: string;
  name: string;
  broker: string;
}

const PERIODS: Period[] = ["1M", "3M", "6M", "1Y", "YTD", "ALL"];

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function plColor(value: number | null) {
  return value == null ? themeColors.textMuted : value >= 0 ? themeColors.success : themeColors.error;
}

function formatPct(n: number | null) {
  if (n == null) return "—";
  const sign = n >= 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

function formatAmount(n: number, currency: string) {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  });
}

function getHeatmapColor(value: number): string {
  if (value === 0) return "rgba(180, 214, 240,0.05)";
  if (value > 0) {
    const intensity = Math.min(value / 10, 1);
    return `rgba(110, 224, 196, ${0.08 + intensity * 0.18})`;
  } else {
    const intensity = Math.min(Math.abs(value) / 10, 1);
    return `rgba(255, 133, 147, ${0.08 + intensity * 0.18})`;
  }
}

export default function PerformancePage() {
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedPortfolio, setSelectedPortfolio] = useState<string>("");
  const [period, setPeriod] = useState<Period>("1Y");
  const [data, setData] = useState<PerformanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [snapshotting, setSnapshotting] = useState(false);
  const [snapshotMsg, setSnapshotMsg] = useState<string | null>(null);

  // Load portfolios
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/portfolio");
        const json = await res.json();
        if (json.success && json.data.length > 0) {
          setPortfolios(json.data);
          setSelectedPortfolio(json.data[0].id);
        }
      } catch {
        /* silent */
      }
      setLoading(false);
    }
    load();
  }, []);

  // Load performance data
  const loadPerformance = useCallback(async () => {
    if (!selectedPortfolio) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/performance?portfolioId=${selectedPortfolio}&period=${period}`,
      );
      const json = await res.json();
      if (json.success) {
        setData(json.data);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, [selectedPortfolio, period]);

  useEffect(() => {
    loadPerformance();
  }, [loadPerformance]);

  const handleSnapshot = async () => {
    setSnapshotting(true);
    setSnapshotMsg(null);
    try {
      const res = await fetch("/api/performance/snapshot", { method: "POST" });
      const json = await res.json();
      if (json.success) {
        const left = (json.data.skipped as { portfolioId: string; reason: string }[])
          .map((x) => `${portfolios.find((p) => p.id === x.portfolioId)?.name ?? "A portfolio"}: ${x.reason}`)
          .join("; ");
        setSnapshotMsg(
          `Snapshot saved for ${json.data.snapshotDate} (${json.data.portfolios.length} portfolios)${left ? `. Not saved for ${left}` : ""}`,
        );
        loadPerformance();
      } else {
        setSnapshotMsg("Failed to create snapshot");
      }
    } catch {
      setSnapshotMsg("Snapshot request failed");
    }
    setSnapshotting(false);
  };

  // Build monthly returns heatmap data
  const heatmapData = data?.monthlyReturns ?? [];
  const years = [...new Set(heatmapData.map((m) => m.year))].sort();

  if (loading && !data) {
    return (
      <>
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      </>
    );
  }

  return (
    <>
      {/* Header */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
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

            }}
          >
            Performance
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Portfolio returns, risk metrics &amp; benchmark comparison
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 2, alignItems: "center" }}>
          {portfolios.length > 1 && (
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <InputLabel>Portfolio</InputLabel>
              <Select
                value={selectedPortfolio}
                onChange={(e) => setSelectedPortfolio(e.target.value)}
                label="Portfolio"
              >
                {portfolios.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name} ({p.broker})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <Button
            variant="outlined"
            size="small"
            startIcon={
              snapshotting ? <CircularProgress size={16} /> : <CameraAlt />
            }
            onClick={handleSnapshot}
            disabled={snapshotting}
            sx={{
              borderColor: themeColors.gold,
              color: themeColors.gold,
              "&:hover": {
                borderColor: themeColors.goldLight,
                backgroundColor: "rgba(255, 138, 102, 0.08)",
              },
            }}
          >
            Snapshot
          </Button>
        </Box>
      </Box>

      {snapshotMsg && (
        <Alert
          severity="info"
          onClose={() => setSnapshotMsg(null)}
          sx={{ mb: 2 }}
        >
          {snapshotMsg}
        </Alert>
      )}

      {data?.snapshotNote && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {data.snapshotNote}
        </Alert>
      )}

      {data?.excluded && data.excluded.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Not in the curve, no exchange rate: {data.excluded.join(", ")}
        </Alert>
      )}

      {/* Period Selector */}
      <Box sx={{ mb: 3 }}>
        <ToggleButtonGroup
          value={period}
          exclusive
          onChange={(_, v) => v && setPeriod(v)}
          size="small"
          sx={{
            "& .MuiToggleButton-root": {
              color: themeColors.textSecondary,
              borderColor: "rgba(108, 201, 218, 0.2)",
              px: 2,
              "&.Mui-selected": {
                backgroundColor: "rgba(255, 138, 102, 0.15)",
                color: themeColors.gold,
                borderColor: themeColors.gold,
                "&:hover": {
                  backgroundColor: "rgba(255, 138, 102, 0.25)",
                },
              },
              "&:hover": {
                backgroundColor: "rgba(180, 214, 240,0.05)",
              },
            },
          }}
        >
          {PERIODS.map((p) => (
            <ToggleButton key={p} value={p}>
              {p}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      {loading && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress sx={{ color: themeColors.gold }} size={28} />
        </Box>
      )}

      {data && !loading && (
        <>
          {/* KPI Cards */}
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 6, md: 2.4 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                      fontSize: "0.8125rem",
                    }}
                  >
                    Total Return
                  </Typography>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      mt: 0.5,
                    }}
                  >
                    {data.totalReturn >= 0 ? (
                      <TrendingUp
                        sx={{ color: themeColors.success, fontSize: 20 }}
                      />
                    ) : (
                      <TrendingDown
                        sx={{ color: themeColors.error, fontSize: 20 }}
                      />
                    )}
                    <Typography
                      variant="h5"
                      sx={{
                        fontWeight: 600,
                        color: plColor(data.totalReturn),
                      }}
                    >
                      {formatPct(data.totalReturn)}
                    </Typography>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 2.4 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                      fontSize: "0.8125rem",
                    }}
                  >
                    Annualized
                  </Typography>
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      mt: 0.5,
                      color: plColor(data.annualizedReturn),
                    }}
                  >
                    {formatPct(data.annualizedReturn)}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 2.4 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                      fontSize: "0.8125rem",
                    }}
                  >
                    vs S&amp;P 500 (SPY)
                  </Typography>
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      mt: 0.5,
                      color: plColor(data.alpha),
                    }}
                  >
                    {formatPct(data.alpha)}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted }}
                  >
                    Excess return: SPY price only, in {data.valueCurrency ?? "your currency"}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 2.4 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                      fontSize: "0.8125rem",
                    }}
                  >
                    Max Drawdown
                  </Typography>
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      mt: 0.5,
                      color: themeColors.error,
                    }}
                  >
                    {data.maxDrawdown.toFixed(2)}%
                  </Typography>
                  {data.maxDrawdownDate && (
                    <Typography
                      variant="caption"
                      sx={{ color: themeColors.textMuted }}
                    >
                      {data.maxDrawdownDate}
                    </Typography>
                  )}
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 2.4 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                      fontSize: "0.8125rem",
                    }}
                  >
                    Sharpe Ratio
                  </Typography>
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      mt: 0.5,
                      color:
                        data.sharpeRatio == null
                          ? themeColors.textMuted
                          : data.sharpeRatio >= 1
                          ? themeColors.success
                          : data.sharpeRatio >= 0
                            ? themeColors.warning
                            : themeColors.error,
                    }}
                  >
                    {data.sharpeRatio == null ? "—" : data.sharpeRatio.toFixed(2)}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted }}
                  >
                    Vol: {data.volatility == null ? "—" : `${data.volatility.toFixed(1)}%`}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          {/* #4: XIRR next to TWR + the flows that feed them */}
          <ReturnsAndFlows
            portfolioId={selectedPortfolio}
            mwr={data.mwr}
            twr={data.twr}
            onFlowsChanged={loadPerformance}
          />

          {/* Chart 1: Performance vs Benchmark */}
          {data.performanceHistory.length > 0 && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    mb: 2,
                  }}
                >
                  <ShowChart sx={{ color: themeColors.gold }} />
                  <Typography variant="h6" sx={{ fontWeight: 600 }}>
                    Performance vs S&amp;P 500 (SPY)
                  </Typography>
                </Box>
                <Box
                  sx={{
                    display: "flex",
                    gap: 3,
                    mb: 1,
                    ml: 6,
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    <Box
                      sx={{
                        width: 16,
                        height: 3,
                        borderRadius: 1,
                        backgroundColor: themeColors.gold,
                      }}
                    />
                    <Typography
                      variant="caption"
                      sx={{ color: themeColors.textSecondary }}
                    >
                      Portfolio
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    <Box
                      sx={{
                        width: 16,
                        height: 3,
                        borderRadius: 1,
                        backgroundColor: "#9db1c2",
                      }}
                    />
                    <Typography
                      variant="caption"
                      sx={{ color: themeColors.textSecondary }}
                    >
                      S&amp;P 500 (SPY)
                    </Typography>
                  </Box>
                </Box>
                <ResponsiveContainer width="100%" height={350}>
                  <LineChart data={data.performanceHistory}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(180, 214, 240, 0.06)"
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      tickFormatter={(v: string) => {
                        const d = new Date(v);
                        return `${MONTH_LABELS[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}`;
                      }}
                      interval="preserveStartEnd"
                      minTickGap={60}
                    />
                    <YAxis
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#143650",
                        border: "1px solid rgba(108, 201, 218, 0.2)",
                        borderRadius: 8,
                        color: "#071b2b",
                      }}
                      formatter={(value, name) => [
                        `${Number(value ?? 0).toFixed(2)}%`,
                        name === "portfolioCumReturn" ? "Portfolio" : "S&P 500 (SPY)",
                      ]}
                      labelFormatter={(label) => label}
                    />
                    <Line
                      type="monotone"
                      dataKey="portfolioCumReturn"
                      stroke={themeColors.gold}
                      strokeWidth={2}
                      dot={false}
                      name="portfolioCumReturn"
                    />
                    <Line
                      type="monotone"
                      dataKey="benchmarkCumReturn"
                      stroke="#9db1c2"
                      strokeWidth={1.5}
                      dot={false}
                      strokeDasharray="4 2"
                      name="benchmarkCumReturn"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {/* Chart 2: Drawdown */}
          {data.drawdownHistory.length > 0 && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  Drawdown from Peak
                </Typography>
                <ResponsiveContainer width="100%" height={200}>
                  <AreaChart data={data.drawdownHistory}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(180, 214, 240, 0.06)"
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      tickFormatter={(v: string) => {
                        const d = new Date(v);
                        return `${MONTH_LABELS[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}`;
                      }}
                      interval="preserveStartEnd"
                      minTickGap={60}
                    />
                    <YAxis
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                      domain={["dataMin", 0]}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#143650",
                        border: "1px solid rgba(108, 201, 218, 0.2)",
                        borderRadius: 8,
                        color: "#071b2b",
                      }}
                      formatter={(value) => [
                        `${Number(value ?? 0).toFixed(2)}%`,
                        "Drawdown",
                      ]}
                      labelFormatter={(label) => label}
                    />
                    <Area
                      type="monotone"
                      dataKey="drawdown"
                      stroke={themeColors.error}
                      fill="rgba(255, 133, 147, 0.2)"
                      strokeWidth={1.5}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {/* Chart 3: Monthly Returns Heatmap */}
          {heatmapData.length > 0 && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  Monthly Returns
                </Typography>
                <Box sx={{ overflowX: "auto" }}>
                  {/* Header row */}
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "60px repeat(12, 1fr)",
                      gap: "2px",
                      mb: "2px",
                      minWidth: 700,
                    }}
                  >
                    <Box />
                    {MONTH_LABELS.map((m) => (
                      <Box
                        key={m}
                        sx={{
                          textAlign: "center",
                          py: 0.5,
                        }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            color: themeColors.textMuted,
                            fontWeight: 600,
                            fontSize: "0.75rem",
                          }}
                        >
                          {m}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                  {/* Data rows */}
                  {years.map((year) => (
                    <Box
                      key={year}
                      sx={{
                        display: "grid",
                        gridTemplateColumns: "60px repeat(12, 1fr)",
                        gap: "2px",
                        mb: "2px",
                        minWidth: 700,
                      }}
                    >
                      <Box
                        sx={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            color: themeColors.textSecondary,
                            fontWeight: 600,
                          }}
                        >
                          {year}
                        </Typography>
                      </Box>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map(
                        (month) => {
                          const entry = heatmapData.find(
                            (m) => m.year === year && m.month === month,
                          );
                          return (
                            <Box
                              key={month}
                              sx={{
                                backgroundColor: entry
                                  ? getHeatmapColor(entry.return)
                                  : "rgba(180, 214, 240, 0.06)",
                                borderRadius: "4px",
                                py: 1,
                                px: 0.5,
                                textAlign: "center",
                                minHeight: 36,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {entry && (
                                <Typography
                                  variant="caption"
                                  sx={{
                                    color: plColor(entry.return),
                                    fontWeight: 600,
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  {entry.return >= 0 ? "+" : ""}
                                  {entry.return.toFixed(1)}%
                                </Typography>
                              )}
                            </Box>
                          );
                        },
                      )}
                    </Box>
                  ))}
                </Box>
              </CardContent>
            </Card>
          )}

          {/* Chart 4: Portfolio Value Over Time */}
          {data.performanceHistory.length > 0 && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  Portfolio Value Over Time
                </Typography>
                <ResponsiveContainer width="100%" height={280}>
                  <AreaChart data={data.performanceHistory}>
                    <defs>
                      <linearGradient
                        id="goldGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor={themeColors.gold}
                          stopOpacity={0.3}
                        />
                        <stop
                          offset="95%"
                          stopColor={themeColors.gold}
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(180, 214, 240, 0.06)"
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      tickFormatter={(v: string) => {
                        const d = new Date(v);
                        return `${MONTH_LABELS[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}`;
                      }}
                      interval="preserveStartEnd"
                      minTickGap={60}
                    />
                    <YAxis
                      tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                      tickFormatter={(v: number) => formatAmount(v, data.valueCurrency ?? "USD")}
                      width={80}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#143650",
                        border: "1px solid rgba(108, 201, 218, 0.2)",
                        borderRadius: 8,
                        color: "#071b2b",
                      }}
                      formatter={(value) => [
                        formatAmount(Number(value ?? 0), data.valueCurrency ?? "USD"),
                        "Portfolio Value",
                      ]}
                      labelFormatter={(label) => label}
                    />
                    <Area
                      type="monotone"
                      dataKey="portfolioValue"
                      stroke={themeColors.gold}
                      fill="url(#goldGradient)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {/* Empty state */}
          {data.performanceHistory.length === 0 && (
            <Card>
              <CardContent sx={{ textAlign: "center", py: 6 }}>
                <ShowChart
                  sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
                />
                <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
                  Not enough data for charts
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.textMuted, mb: 2 }}
                >
                  Import trades or take daily snapshots to build performance
                  history
                </Typography>
                <Button
                  variant="outlined"
                  onClick={handleSnapshot}
                  startIcon={<CameraAlt />}
                  sx={{
                    borderColor: themeColors.gold,
                    color: themeColors.gold,
                    "&:hover": {
                      borderColor: themeColors.goldLight,
                      backgroundColor: "rgba(255, 138, 102, 0.08)",
                    },
                  }}
                >
                  Take First Snapshot
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {!data && !loading && portfolios.length === 0 && (
        <Card>
          <CardContent sx={{ textAlign: "center", py: 6 }}>
            <ShowChart
              sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
            />
            <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
              No portfolios found
            </Typography>
            <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
              Import a portfolio first to track performance
            </Typography>
          </CardContent>
        </Card>
      )}
    </>
  );
}
