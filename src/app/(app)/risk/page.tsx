"use client";

import { useState, useEffect } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  InputAdornment,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  CircularProgress,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Calculate, LocalFireDepartment, GridOn } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatCurrency, getCurrencySymbol } from "@/lib/formatCurrency";
import { useBaseCurrency } from "@/components/ui/BaseCurrency";

const num = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
/** A price in the currency the share trades in; London prices come in pence. */
const priceText = (n: number, currency: string) =>
  currency === "GBp" || currency === "GBX" ? `${n.toFixed(2)}p` : formatCurrency(n, currency);

interface HeatRow {
  ticker: string;
  shares: number;
  currency: string;
  price: number;
  atr: number | null;
  stop: number | null;
  risk: number | null;
  riskPct: number | null;
}
interface PortfolioRiskData {
  baseCurrency: string;
  excluded: string[];
  totalValue: number;
  totalHeatPct: number;
  rows: HeatRow[];
  correlation: { tickers: string[]; matrix: (number | null)[][] };
}

// Correlation cell colour: red = highly correlated (concentration risk),
// neutral cream near 0, sea/green = diversifying (negative).
const corrColor = (v: number | null): string => {
  if (v == null) return "transparent";
  if (v >= 0.7) return "rgba(255, 133, 147,0.30)";
  if (v >= 0.4) return "rgba(255, 133, 147,0.15)";
  if (v <= -0.3) return "rgba(110, 224, 196,0.22)";
  return "rgba(180, 214, 240,0.04)";
};

function Metric({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub?: string;
  color?: string;
}) {
  return (
    <Box>
      <Typography
        sx={{
          color: themeColors.textMuted,
          fontWeight: 600,
          fontSize: "0.8125rem",
        }}
      >
        {label}
      </Typography>
      <Typography
        sx={{ fontWeight: 600, fontSize: "1.5rem", color: color ?? themeColors.ink, lineHeight: 1.2 }}
      >
        {value}
      </Typography>
      {sub && (
        <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
          {sub}
        </Typography>
      )}
    </Box>
  );
}

export default function RiskPage() {
  const baseCurrency = useBaseCurrency();
  const money = (n: number) => formatCurrency(n, baseCurrency);
  const symbol = getCurrencySymbol(baseCurrency);
  const [account, setAccount] = useState("25000");
  const [riskPct, setRiskPct] = useState("1");
  const [entry, setEntry] = useState("100");
  const [stop, setStop] = useState("95");

  const [risk, setRisk] = useState<PortfolioRiskData | null>(null);
  const [riskLoading, setRiskLoading] = useState(true);
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/portfolio/risk");
        const json = await res.json();
        if (json.success) setRisk(json.data);
      } catch {
        /* silent */
      }
      setRiskLoading(false);
    })();
  }, []);

  const acct = num(account);
  const rPct = num(riskPct);
  const ent = num(entry);
  const stp = num(stop);

  const riskPerShare = Math.abs(ent - stp);
  const isLong = stp < ent;
  const direction = riskPerShare === 0 ? "—" : isLong ? "Long" : "Short";
  const riskAmount = (acct * rPct) / 100;
  const shares = riskPerShare > 0 ? Math.floor(riskAmount / riskPerShare) : 0;
  const positionSize = shares * ent;
  const positionPct = acct > 0 ? (positionSize / acct) * 100 : 0;
  const stopDistPct = ent > 0 ? (riskPerShare / ent) * 100 : 0;
  const actualRisk = shares * riskPerShare;

  // R-multiple targets (price + total $ gain at that target)
  const rTargets = [1, 2, 3].map((r) => {
    const price = isLong
      ? ent + r * riskPerShare
      : ent - r * riskPerShare;
    const gain = r * actualRisk;
    return { r, price, gain };
  });

  const valid = acct > 0 && ent > 0 && riskPerShare > 0 && shares > 0;

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Calculate sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Position size
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Position size from a fixed-fractional risk model. Risk the same small
          slice of the account every trade — that&apos;s what keeps you in the game.
        </Typography>
      </Box>
      <Grid container spacing={3}>
        {/* Inputs */}
        <Grid size={{ xs: 12, md: 5 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                Trade Inputs
              </Typography>
              <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
                <TextField
                  label="Account size"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  type="number"
                  fullWidth
                  slotProps={{
                    input: {
                      startAdornment: <InputAdornment position="start">{symbol}</InputAdornment>,
                    }
                  }}
                />
                <TextField
                  label="Risk per trade"
                  value={riskPct}
                  onChange={(e) => setRiskPct(e.target.value)}
                  type="number"
                  fullWidth
                  helperText="Pros risk 0.5–2% per trade"
                  slotProps={{
                    input: {
                      endAdornment: <InputAdornment position="end">%</InputAdornment>,
                    }
                  }}
                />
                <TextField
                  label="Entry price"
                  value={entry}
                  onChange={(e) => setEntry(e.target.value)}
                  type="number"
                  fullWidth
                  slotProps={{
                    input: {
                      startAdornment: <InputAdornment position="start">{symbol}</InputAdornment>,
                    }
                  }}
                />
                <TextField
                  label="Stop-loss price"
                  value={stop}
                  onChange={(e) => setStop(e.target.value)}
                  type="number"
                  fullWidth
                  helperText={
                    riskPerShare > 0
                      ? `${direction} · stop ${stopDistPct.toFixed(2)}% away`
                      : "Stop must differ from entry"
                  }
                  slotProps={{
                    input: {
                      startAdornment: <InputAdornment position="start">{symbol}</InputAdornment>,
                    }
                  }}
                />
              </Box>
            </CardContent>
          </Card>
        </Grid>

        {/* Results */}
        <Grid size={{ xs: 12, md: 7 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  mb: 2,
                }}
              >
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  Position
                </Typography>
                {valid && (
                  <Chip
                    label={direction}
                    size="small"
                    sx={{
                      bgcolor: isLong
                        ? "rgba(110, 224, 196,0.12)"
                        : "rgba(255, 133, 147,0.12)",
                      color: isLong ? themeColors.success : themeColors.error,
                      fontWeight: 600,
                    }}
                  />
                )}
              </Box>

              {!valid ? (
                <Typography sx={{ color: themeColors.textMuted }}>
                  Enter an account size, entry and a different stop price to size
                  the position.
                </Typography>
              ) : (
                <>
                  <Grid container spacing={2.5}>
                    <Grid size={6}>
                      <Metric
                        label="Shares"
                        value={shares.toLocaleString()}
                        sub={`${positionPct.toFixed(1)}% of account`}
                        color={themeColors.clay}
                      />
                    </Grid>
                    <Grid size={6}>
                      <Metric label="Position size" value={money(positionSize)} />
                    </Grid>
                    <Grid size={6}>
                      <Metric
                        label={`Risk (${baseCurrency})`}
                        value={money(actualRisk)}
                        sub={`${riskPct}% of account`}
                        color={themeColors.error}
                      />
                    </Grid>
                    <Grid size={6}>
                      <Metric
                        label="Risk / share"
                        value={money(riskPerShare)}
                        sub={`${stopDistPct.toFixed(2)}% stop`}
                      />
                    </Grid>
                  </Grid>

                  <Typography
                    sx={{
                      mt: 3,
                      mb: 1,
                      fontWeight: 600,
                      color: themeColors.textMuted,
                      fontSize: "0.8125rem",
                    }}
                  >
                    Profit targets (reward : risk)
                  </Typography>
                  <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
                    {rTargets.map((t) => (
                      <Box
                        key={t.r}
                        sx={{ flex: "1 1 120px", pr: 1.5 }}
                      >
                        <Typography sx={{ fontWeight: 600, color: themeColors.success }}>
                          {t.r}R
                        </Typography>
                        <Typography sx={{ fontWeight: 600, color: themeColors.ink }}>
                          {money(t.price)}
                        </Typography>
                        <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                          +{money(t.gain)}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted, display: "block", mt: 2 }}
                  >
                    Sizing only — research, not advice. Slippage, fees and gaps
                    can push real losses beyond the modelled risk.
                  </Typography>
                </>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
      {/* Portfolio Heat */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
            <LocalFireDepartment sx={{ color: themeColors.gold }} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              Portfolio Heat
            </Typography>
            {risk && risk.rows.length > 0 && (
              <Chip
                label={`${risk.totalHeatPct.toFixed(1)}% total open risk`}
                size="small"
                sx={{
                  ml: 1,
                  fontWeight: 600,
                  backgroundColor:
                    risk.totalHeatPct > 6 ? "rgba(255, 133, 147,0.15)" : "rgba(110, 224, 196,0.15)",
                  color: risk.totalHeatPct > 6 ? themeColors.error : themeColors.success,
                }}
              />
            )}
          </Box>
          <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mb: 1.5 }}>
            Open risk if every holding hit a 2x ATR(14) stop (positions carry no
            stored stop). Total &gt; ~6% of equity = over-exposed. Research, not advice.
          </Typography>
          {riskLoading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
              <CircularProgress size={28} sx={{ color: themeColors.gold }} />
            </Box>
          ) : !risk || risk.rows.length === 0 ? (
            <Typography sx={{ color: themeColors.textMuted, py: 2 }}>
              No positions — import a portfolio to see open-risk heat.
            </Typography>
          ) : (
            <TableContainer>
              {risk.excluded.length > 0 && (
                <Typography variant="caption" sx={{ color: themeColors.error, display: "block", mb: 1 }}>
                  Not in the total, no exchange rate right now: {risk.excluded.join(", ")}
                </Typography>
              )}
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>Ticker</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>Shares</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>Price</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>ATR(14)</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>2x ATR Stop</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>Risk {baseCurrency}</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>Risk %</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {risk.rows.map((r) => (
                    <TableRow key={r.ticker} hover>
                      <TableCell><Typography sx={{ fontWeight: 600, color: themeColors.gold }}>{r.ticker}</Typography></TableCell>
                      <TableCell align="right">{r.shares}</TableCell>
                      <TableCell align="right">{priceText(r.price, r.currency)}</TableCell>
                      <TableCell align="right">{r.atr != null ? r.atr.toFixed(2) : "—"}</TableCell>
                      <TableCell align="right">{r.stop != null ? priceText(r.stop, r.currency) : "—"}</TableCell>
                      <TableCell align="right">{r.risk != null ? money(r.risk) : "—"}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: (r.riskPct ?? 0) > 2 ? themeColors.error : themeColors.textSecondary }}>
                        {r.riskPct != null ? `${r.riskPct.toFixed(2)}%` : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>
      {/* Correlation matrix */}
      {risk && risk.correlation.tickers.length > 1 && (
        <Card sx={{ mt: 3 }}>
          <CardContent>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
              <GridOn sx={{ color: themeColors.gold }} />
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                Correlation
              </Typography>
            </Box>
            <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mb: 1.5 }}>
              90-day daily-return correlation. Red = moves together (concentration
              risk — several names are really one bet); green = diversifying.
            </Typography>
            <TableContainer>
              <Table size="small" sx={{ "& td, & th": { textAlign: "center", px: 1 } }}>
                <TableHead>
                  <TableRow>
                    <TableCell />
                    {risk.correlation.tickers.map((t) => (
                      <TableCell key={t} sx={{ fontWeight: 600, color: themeColors.textSecondary }}>{t}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {risk.correlation.matrix.map((row, i) => (
                    <TableRow key={risk.correlation.tickers[i]}>
                      <TableCell sx={{ fontWeight: 600, color: themeColors.gold }}>
                        {risk.correlation.tickers[i]}
                      </TableCell>
                      {row.map((v, j) => (
                        <TableCell
                          key={j}
                          sx={{ backgroundColor: i === j ? "transparent" : corrColor(v), fontSize: "0.75rem" }}
                        >
                          {v == null ? "—" : v.toFixed(2)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      )}
    </>
  );
}
