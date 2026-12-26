"use client";

import {
  Box,
  Typography,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { themeColors } from "@/lib/theme-constants";
import { formatMoney, formatSignedMoney, plColor } from "./helpers";
import type { Summary } from "./types";

interface GainsSummaryProps {
  summary: Summary;
  onTickerClick: (ticker: string) => void;
}

export function GainsSummary({ summary, onTickerClick }: GainsSummaryProps) {
  const closedRows = summary.byCurrency.filter((r) => r.closedLots > 0);
  // Bars are scaled within each currency — magnitudes in € and $ are not
  // comparable without a conversion, so they are not drawn on one scale.
  const maxByCurrency = new Map<string, number>();
  for (const m of summary.monthlyRealizedGains) {
    maxByCurrency.set(
      m.currency,
      Math.max(maxByCurrency.get(m.currency) ?? 1, Math.abs(m.gain)),
    );
  }

  return (
    <Grid container spacing={3}>
      {/* Realized per currency */}
      <Grid size={{ xs: 12, md: 4 }}>
        <Card>
          <CardContent>
            <Typography
              variant="h6"
              sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
            >
              Realized by Currency
            </Typography>
            {closedRows.length === 0 ? (
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                No closed lots yet.
              </Typography>
            ) : (
              closedRows.map((r) => (
                <Box
                  key={r.currency}
                  sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}
                >
                  <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
                    {r.currency} · {r.closedLots} closed lot{r.closedLots === 1 ? "" : "s"}
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{ fontWeight: 600, color: plColor(r.realizedGain) }}
                  >
                    {formatSignedMoney(r.realizedGain, r.currency)}
                  </Typography>
                </Box>
              ))
            )}

            <Typography
              variant="subtitle2"
              sx={{ fontWeight: 600, mt: 3, mb: 1, color: themeColors.gold }}
            >
              Realized by year
            </Typography>
            {summary.yearlyRealizedGains.length === 0 ? (
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                No closed lots yet.
              </Typography>
            ) : (
              summary.yearlyRealizedGains.map((y) => (
                <Box
                  key={`${y.year}-${y.currency}`}
                  sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}
                >
                  <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
                    {y.year} · {y.currency} · {y.closedLots} closed lot{y.closedLots === 1 ? "" : "s"}
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: plColor(y.gain) }}>
                    {formatSignedMoney(y.gain, y.currency)}
                  </Typography>
                </Box>
              ))
            )}
          </CardContent>
        </Card>
      </Grid>

      {/* Monthly realized gains, one bar per month and currency */}
      <Grid size={{ xs: 12, md: 8 }}>
        <Card>
          <CardContent>
            <Typography
              variant="h6"
              sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
            >
              Monthly Realized Gains
            </Typography>
            {summary.monthlyRealizedGains.length > 0 ? (
              <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                {summary.monthlyRealizedGains.map((m) => {
                  const max = maxByCurrency.get(m.currency) ?? 1;
                  const barWidth = Math.max(2, (Math.abs(m.gain) / max) * 100);
                  const isPositive = m.gain >= 0;
                  return (
                    <Box
                      key={`${m.month}-${m.currency}`}
                      sx={{ display: "flex", alignItems: "center", gap: 1 }}
                    >
                      <Typography
                        variant="caption"
                        sx={{ color: themeColors.textMuted, minWidth: 90, textAlign: "right" }}
                      >
                        {m.month} {m.currency}
                      </Typography>
                      <Box sx={{ flex: 1, display: "flex", alignItems: "center" }}>
                        <Box
                          sx={{
                            width: `${barWidth}%`,
                            height: 20,
                            borderRadius: 1,
                            backgroundColor: isPositive
                              ? "rgba(110, 224, 196,0.6)"
                              : "rgba(255, 133, 147,0.6)",
                            transition: "width 0.3s ease",
                          }}
                        />
                      </Box>
                      <Typography
                        variant="caption"
                        sx={{
                          color: plColor(m.gain),
                          fontWeight: 600,
                          minWidth: 90,
                          textAlign: "right",
                        }}
                      >
                        {formatSignedMoney(m.gain, m.currency)}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
            ) : (
              <Typography
                variant="body2"
                sx={{ color: themeColors.textMuted, textAlign: "center", py: 4 }}
              >
                No realized gains to display
              </Typography>
            )}
          </CardContent>
        </Card>
      </Grid>

      {/* Per-ticker summary, one row per ticker and currency */}
      {summary.byTicker.length > 0 && (
        <Grid size={12}>
          <Card>
            <CardContent>
              <Typography
                variant="h6"
                sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
              >
                Summary by Ticker
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      {[
                        "Ticker",
                        "Currency",
                        "Open Lots",
                        "Closed Lots",
                        "Cost Basis",
                        "Unrealized",
                        "Realized",
                        "Total",
                      ].map((h, i) => (
                        <TableCell
                          key={h}
                          align={i < 2 ? "left" : "right"}
                          sx={{ color: themeColors.textMuted }}
                        >
                          {h}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {summary.byTicker.map((t) => {
                      const total = t.unrealizedGain + t.realizedGain;
                      return (
                        <TableRow
                          key={`${t.ticker}-${t.currency}`}
                          hover
                          sx={{ cursor: "pointer" }}
                          onClick={() => onTickerClick(t.ticker)}
                        >
                          <TableCell>
                            <Typography sx={{ fontWeight: 600, color: themeColors.gold }}>
                              {t.ticker}
                            </Typography>
                          </TableCell>
                          <TableCell>{t.currency}</TableCell>
                          <TableCell align="right">{t.openLots}</TableCell>
                          <TableCell align="right">{t.closedLots}</TableCell>
                          <TableCell align="right">
                            {formatMoney(t.costBasis, t.currency)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ color: plColor(t.unrealizedGain), fontWeight: 600 }}
                          >
                            {formatSignedMoney(t.unrealizedGain, t.currency)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ color: plColor(t.realizedGain), fontWeight: 600 }}
                          >
                            {formatSignedMoney(t.realizedGain, t.currency)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ color: plColor(total), fontWeight: 600 }}
                          >
                            {formatSignedMoney(total, t.currency)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </Grid>
      )}
    </Grid>
  );
}
