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
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Alert,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  Balance,
  Save,
  RestartAlt,
  TrendingUp,
  TrendingDown,
  SwapVert,
  PieChart,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatCurrency";
import { useBaseCurrency } from "@/components/ui/BaseCurrency";

interface Position {
  id: string;
  ticker: string;
  shares: number;
  avgCost: number;
  currency: string;
  currentPrice: number;
  marketValue: number;
  convertedMarketValue: number;
  positionCurrency: string;
}

interface Portfolio {
  id: string;
  name: string;
  broker: string;
  baseCurrency: string;
  positions: Position[];
  totalConvertedMarketValue: number;
  totalMarketValue: number;
}

interface RebalanceRow {
  ticker: string;
  currentValue: number;
  currentPct: number;
  targetPct: number;
  diffPct: number;
  action: "BUY" | "SELL" | "HOLD";
  amount: number;
  shares: number;
  currentPrice: number;
}

export default function RebalancePage() {
  const userBase = useBaseCurrency();
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState("");
  const [targets, setTargets] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [warning, setWarning] = useState("");

  const selectedPortfolio = portfolios.find(
    (p) => p.id === selectedPortfolioId,
  );
  const baseCurrency = selectedPortfolio?.baseCurrency || userBase;
  const totalValue =
    selectedPortfolio?.totalConvertedMarketValue ??
    selectedPortfolio?.totalMarketValue ??
    0;

  const loadPortfolios = useCallback(async () => {
    try {
      const res = await fetch("/api/portfolio/live");
      const json = await res.json();
      if (json.success) {
        const data = json.data;
        const list: Portfolio[] = Array.isArray(data)
          ? data
          : (data.portfolios ?? []);
        setPortfolios(list);
        if (list.length > 0 && !selectedPortfolioId) {
          setSelectedPortfolioId(list[0].id);
        }
      }
    } catch (e) {
      console.error("Failed to load portfolios:", e);
    }
    setLoading(false);
  }, [selectedPortfolioId]);

  const loadTargets = useCallback(async (portfolioId: string) => {
    try {
      const res = await fetch(`/api/portfolio/${portfolioId}/targets`);
      const json = await res.json();
      if (json.success) {
        setTargets(json.data ?? {});
      }
    } catch (e) {
      console.error("Failed to load targets:", e);
    }
  }, []);

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios]);

  useEffect(() => {
    if (selectedPortfolioId) {
      loadTargets(selectedPortfolioId);
    }
  }, [selectedPortfolioId, loadTargets]);

  // Validate targets sum
  useEffect(() => {
    const sum = Object.values(targets).reduce((s, v) => s + (v || 0), 0);
    if (sum > 100) {
      setWarning(
        `Target allocations sum to ${sum.toFixed(1)}% — must be 100% or less`,
      );
    } else {
      setWarning("");
    }
  }, [targets]);

  const handleTargetChange = (ticker: string, value: string) => {
    const num = parseFloat(value);
    if (value === "") {
      setTargets((prev) => {
        const next = { ...prev };
        delete next[ticker];
        return next;
      });
    } else if (!isNaN(num) && num >= 0 && num <= 100) {
      setTargets((prev) => ({ ...prev, [ticker]: num }));
    }
  };

  const handleSave = async () => {
    if (!selectedPortfolioId) return;
    const sum = Object.values(targets).reduce((s, v) => s + (v || 0), 0);
    if (sum > 100) return;

    setSaving(true);
    try {
      const res = await fetch(`/api/portfolio/${selectedPortfolioId}/targets`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targets),
      });
      const json = await res.json();
      if (!json.success) {
        console.error("Save failed:", json.error);
      }
    } catch (e) {
      console.error("Failed to save targets:", e);
    }
    setSaving(false);
  };

  const handleReset = () => {
    setTargets({});
  };

  // Compute rebalance rows
  const rows: RebalanceRow[] = (selectedPortfolio?.positions ?? []).map(
    (pos) => {
      const currentValue = pos.convertedMarketValue ?? pos.marketValue;
      const currentPct = totalValue > 0 ? (currentValue / totalValue) * 100 : 0;
      const targetPct = targets[pos.ticker] ?? 0;
      const diffPct = targetPct - currentPct;
      const amount = (diffPct / 100) * totalValue;
      const shares =
        pos.currentPrice > 0 ? Math.abs(amount) / pos.currentPrice : 0;

      let action: "BUY" | "SELL" | "HOLD";
      if (targetPct === 0) {
        action = "HOLD";
      } else if (diffPct > 1) {
        action = "BUY";
      } else if (diffPct < -1) {
        action = "SELL";
      } else {
        action = "HOLD";
      }

      return {
        ticker: pos.ticker,
        currentValue,
        currentPct,
        targetPct,
        diffPct,
        action,
        amount: Math.abs(amount),
        shares: parseFloat(shares.toFixed(2)),
        currentPrice: pos.currentPrice,
      };
    },
  );

  const totalTargetPct = Object.values(targets).reduce(
    (s, v) => s + (v || 0),
    0,
  );
  const unallocatedPct = 100 - totalTargetPct;
  const tradesNeeded = rows.filter((r) => r.action !== "HOLD").length;

  const fmt = (n: number) => formatCurrencyCompact(n, baseCurrency);
  const fmtFull = (n: number) => formatCurrency(n, baseCurrency);

  if (loading) {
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
            Rebalance Calculator
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Set target allocations and see what trades are needed
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button
            variant="outlined"
            startIcon={<RestartAlt />}
            onClick={handleReset}
            sx={{
              borderColor: "rgba(255, 138, 102, 0.3)",
              color: themeColors.textSecondary,
              "&:hover": { borderColor: themeColors.gold },
            }}
          >
            Reset
          </Button>
          <Button
            variant="contained"
            startIcon={saving ? <CircularProgress size={18} /> : <Save />}
            onClick={handleSave}
            disabled={saving || !!warning || !selectedPortfolioId}
            sx={{
              background: themeColors.clay,
              "&:hover": { background: themeColors.goldDark },
            }}
          >
            Save Targets
          </Button>
        </Box>
      </Box>
      {/* Portfolio Selector */}
      <Card sx={{ mb: 3, p: 0 }}>
        <CardContent>
          <FormControl fullWidth size="small">
            <InputLabel sx={{ color: themeColors.textMuted }}>
              Select Portfolio
            </InputLabel>
            <Select
              value={selectedPortfolioId}
              onChange={(e) => setSelectedPortfolioId(e.target.value)}
              label="Select Portfolio"
              sx={{
                color: themeColors.textPrimary,
                "& .MuiOutlinedInput-notchedOutline": {
                  borderColor: "rgba(255, 138, 102, 0.3)",
                },
                "&:hover .MuiOutlinedInput-notchedOutline": {
                  borderColor: "rgba(255, 138, 102, 0.5)",
                },
              }}
            >
              {portfolios.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name} ({p.broker}) — {p.positions.length} positions
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </CardContent>
      </Card>
      {warning && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {warning}
        </Alert>
      )}
      {selectedPortfolio && (
        <>
          {/* Summary Stats */}
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                    }}
                  >
                    Total Value
                  </Typography>
                  <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
                    {fmt(totalValue)}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                    }}
                  >
                    Allocated
                  </Typography>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      mt: 0.5,
                    }}
                  >
                    <PieChart sx={{ fontSize: 20, color: themeColors.gold }} />
                    <Typography variant="h5" sx={{ fontWeight: 600 }}>
                      {totalTargetPct.toFixed(1)}%
                    </Typography>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                    }}
                  >
                    Unallocated (Cash)
                  </Typography>
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      mt: 0.5,
                      color:
                        unallocatedPct < 0
                          ? themeColors.error
                          : themeColors.textPrimary,
                    }}
                  >
                    {unallocatedPct.toFixed(1)}%
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                    }}
                  >
                    Trades Needed
                  </Typography>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      mt: 0.5,
                    }}
                  >
                    <SwapVert
                      sx={{
                        fontSize: 20,
                        color:
                          tradesNeeded > 0
                            ? themeColors.warning
                            : themeColors.success,
                      }}
                    />
                    <Typography variant="h5" sx={{ fontWeight: 600 }}>
                      {tradesNeeded}
                    </Typography>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          {/* Rebalance Table */}
          <Card>
            <CardContent>
              <Box
                sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}
              >
                <Balance sx={{ color: themeColors.gold }} />
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  Rebalance Plan
                </Typography>
              </Box>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ color: themeColors.textMuted }}>
                        Ticker
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Current Value
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Current %
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="center"
                      >
                        Target %
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Diff %
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="center"
                      >
                        Action
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Amount ({baseCurrency})
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Shares
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.ticker} hover>
                        <TableCell>
                          <Typography
                            sx={{ fontWeight: 600, color: themeColors.gold }}
                          >
                            {row.ticker}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          {fmtFull(row.currentValue)}
                        </TableCell>
                        <TableCell align="right">
                          {row.currentPct.toFixed(1)}%
                        </TableCell>
                        <TableCell align="center">
                          <TextField
                            size="small"
                            type="number"
                            value={
                              targets[row.ticker] !== undefined
                                ? targets[row.ticker]
                                : ""
                            }
                            onChange={(e) =>
                              handleTargetChange(row.ticker, e.target.value)
                            }
                            placeholder="0"
                            sx={{
                              width: 80,
                              "& .MuiOutlinedInput-root": {
                                color: themeColors.textPrimary,
                                "& .MuiOutlinedInput-notchedOutline": {
                                  borderColor: "rgba(255, 138, 102, 0.3)",
                                },
                                "&:hover .MuiOutlinedInput-notchedOutline": {
                                  borderColor: "rgba(255, 138, 102, 0.5)",
                                },
                                "&.Mui-focused .MuiOutlinedInput-notchedOutline":
                                  {
                                    borderColor: themeColors.gold,
                                  },
                              },
                              "& input": {
                                textAlign: "center",
                                py: 0.5,
                              },
                            }}
                            slotProps={{
                              htmlInput: { min: 0, max: 100, step: 0.5 }
                            }}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Typography
                            sx={{
                              color:
                                row.targetPct === 0
                                  ? themeColors.textMuted
                                  : row.diffPct > 0
                                    ? themeColors.success
                                    : row.diffPct < 0
                                      ? themeColors.error
                                      : themeColors.textSecondary,
                              fontWeight: 500,
                            }}
                          >
                            {row.targetPct === 0
                              ? "—"
                              : `${row.diffPct >= 0 ? "+" : ""}${row.diffPct.toFixed(1)}%`}
                          </Typography>
                        </TableCell>
                        <TableCell align="center">
                          {row.targetPct === 0 ? (
                            <Chip
                              label="—"
                              size="small"
                              sx={{
                                backgroundColor: "rgba(157, 177, 194,0.15)",
                                color: themeColors.textMuted,
                                fontWeight: 600,
                                fontSize: "0.75rem",
                              }}
                            />
                          ) : row.action === "BUY" ? (
                            <Chip
                              icon={
                                <TrendingUp
                                  sx={{ fontSize: 16, color: "inherit" }}
                                />
                              }
                              label="BUY"
                              size="small"
                              sx={{
                                backgroundColor: "rgba(110, 224, 196,0.15)",
                                color: themeColors.success,
                                fontWeight: 600,
                                fontSize: "0.75rem",
                              }}
                            />
                          ) : row.action === "SELL" ? (
                            <Chip
                              icon={
                                <TrendingDown
                                  sx={{ fontSize: 16, color: "inherit" }}
                                />
                              }
                              label="SELL"
                              size="small"
                              sx={{
                                backgroundColor: "rgba(255, 133, 147,0.15)",
                                color: themeColors.error,
                                fontWeight: 600,
                                fontSize: "0.75rem",
                              }}
                            />
                          ) : (
                            <Chip
                              label="HOLD"
                              size="small"
                              sx={{
                                backgroundColor: "rgba(157, 177, 194,0.15)",
                                color: themeColors.textSecondary,
                                fontWeight: 600,
                                fontSize: "0.75rem",
                              }}
                            />
                          )}
                        </TableCell>
                        <TableCell align="right">
                          {row.targetPct === 0 ? (
                            <Typography sx={{ color: themeColors.textMuted }}>
                              —
                            </Typography>
                          ) : (
                            <Typography
                              sx={{
                                color:
                                  row.action === "BUY"
                                    ? themeColors.success
                                    : row.action === "SELL"
                                      ? themeColors.error
                                      : themeColors.textSecondary,
                                fontWeight: 500,
                              }}
                            >
                              {fmtFull(row.amount)}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          {row.targetPct === 0 ? (
                            <Typography sx={{ color: themeColors.textMuted }}>
                              —
                            </Typography>
                          ) : (
                            <Typography
                              sx={{
                                color: themeColors.textSecondary,
                                fontWeight: 500,
                              }}
                            >
                              {row.shares.toFixed(2)}
                            </Typography>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}

                    {/* Total Row */}
                    <TableRow
                      sx={{
                        "& td": {
                          borderTop: `1px solid rgba(255, 138, 102, 0.2)`,
                          fontWeight: 600,
                        },
                      }}
                    >
                      <TableCell>
                        <Typography sx={{ fontWeight: 600 }}>TOTAL</Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography sx={{ fontWeight: 600 }}>
                          {fmtFull(totalValue)}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography sx={{ fontWeight: 600 }}>100.0%</Typography>
                      </TableCell>
                      <TableCell align="center">
                        <Typography
                          sx={{
                            fontWeight: 600,
                            color:
                              totalTargetPct > 100
                                ? themeColors.error
                                : themeColors.gold,
                          }}
                        >
                          {totalTargetPct.toFixed(1)}%
                        </Typography>
                      </TableCell>
                      <TableCell align="right" />
                      <TableCell align="center">
                        <Chip
                          label={`${tradesNeeded} trade${tradesNeeded !== 1 ? "s" : ""}`}
                          size="small"
                          sx={{
                            backgroundColor: "rgba(255, 138, 102, 0.15)",
                            color: themeColors.gold,
                            fontWeight: 600,
                          }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <Typography sx={{ fontWeight: 600 }}>
                          {fmtFull(
                            rows
                              .filter((r) => r.targetPct > 0)
                              .reduce((s, r) => s + r.amount, 0),
                          )}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" />
                    </TableRow>
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </>
      )}
      {portfolios.length === 0 && (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <Balance sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }} />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            No portfolios found
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
            Import a portfolio first to set rebalance targets
          </Typography>
        </Box>
      )}
    </>
  );
}
