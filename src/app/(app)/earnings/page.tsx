"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import { CalendarMonth } from "@mui/icons-material";
import FmpKeyNote from "@/components/ui/FmpKeyNote";
import { themeColors } from "@/lib/theme-constants";

interface EarningsEvent {
  date: string;
  symbol: string;
  eps: number | null;
  epsEstimated: number | null;
  revenue: number | null;
  revenueEstimated: number | null;
  time: string;
  fiscalDateEnding: string;
}

interface EarningsData {
  upcoming: EarningsEvent[];
  recent: EarningsEvent[];
  holdingTickers: string[];
  watchlistTickers: string[];
}

function formatRevenue(n: number | null) {
  if (n === null) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
  return `$${n.toLocaleString()}`;
}

function surprisePercent(
  actual: number | null,
  estimated: number | null,
): string | null {
  if (actual === null || estimated === null || estimated === 0) return null;
  return (((actual - estimated) / Math.abs(estimated)) * 100).toFixed(1);
}

export default function EarningsPage() {
  const router = useRouter();
  const [data, setData] = useState<EarningsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsKey, setNeedsKey] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/earnings");
        const json = await res.json();
        if (json.success) setData(json.data);
        setNeedsKey(json.needsKey === true);
      } catch {
        /* silent */
      }
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return (
      <>
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      </>
    );
  }

  const holdingSet = new Set(data?.holdingTickers ?? []);
  const watchlistSet = new Set(data?.watchlistTickers ?? []);

  function TickerBadge({ symbol }: { symbol: string }) {
    return (
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        <Typography
          sx={{
            fontWeight: 600,
            color: themeColors.gold,
            cursor: "pointer",
            "&:hover": { textDecoration: "underline" },
          }}
          onClick={() => router.push(`/stock/${symbol}`)}
        >
          {symbol}
        </Typography>
        {holdingSet.has(symbol) && (
          <Chip
            label="Holding"
            size="small"
            sx={{
              height: 18,
              fontSize: "0.75rem",
              backgroundColor: "rgba(255, 138, 102, 0.2)",
              color: themeColors.gold,
            }}
          />
        )}
        {watchlistSet.has(symbol) && !holdingSet.has(symbol) && (
          <Chip
            label="Watchlist"
            size="small"
            sx={{
              height: 18,
              fontSize: "0.75rem",
              backgroundColor: "rgba(108, 201, 218, 0.2)",
              color: themeColors.accentBlue,
            }}
          />
        )}
      </Box>
    );
  }

  function TimeChip({ time }: { time: string }) {
    if (time === "bmo")
      return (
        <Chip
          label="BMO"
          size="small"
          sx={{
            height: 18,
            fontSize: "0.75rem",
            backgroundColor: "rgba(242, 196, 107,0.2)",
            color: themeColors.warning,
          }}
        />
      );
    if (time === "amc")
      return (
        <Chip
          label="AMC"
          size="small"
          sx={{
            height: 18,
            fontSize: "0.75rem",
            backgroundColor: "rgba(143, 203, 180, 0.2)",
            color: themeColors.sage,
          }}
        />
      );
    return (
      <Chip label="—" size="small" sx={{ height: 18, fontSize: "0.75rem" }} />
    );
  }

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Typography
          variant="h4"
          sx={{
            fontWeight: 600,
            color: "var(--ink)",
              fontFamily: "var(--font-display)",

          }}
        >
          Earnings Calendar
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Upcoming and recent earnings for your holdings &amp; watchlists — or the
          liquid market universe when you haven&apos;t set any up
        </Typography>
      </Box>

      {needsKey && <FmpKeyNote what="The earnings calendar" />}

      {/* Upcoming Earnings */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}>
            <CalendarMonth sx={{ color: themeColors.gold }} />
            <Typography
              variant="h6"
              sx={{ fontWeight: 600, color: themeColors.gold }}
            >
              Upcoming Earnings
            </Typography>
            <Chip
              label={`${data?.upcoming.length ?? 0} events`}
              size="small"
              variant="outlined"
            />
          </Box>
          {data?.upcoming.length ? (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Date
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Ticker
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Time
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      EPS Est
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Revenue Est
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.upcoming.map((e, i) => (
                    <TableRow key={`${e.symbol}-${e.date}-${i}`}>
                      <TableCell>{e.date}</TableCell>
                      <TableCell>
                        <TickerBadge symbol={e.symbol} />
                      </TableCell>
                      <TableCell>
                        <TimeChip time={e.time} />
                      </TableCell>
                      <TableCell align="right">
                        {e.epsEstimated !== null
                          ? `$${e.epsEstimated.toFixed(2)}`
                          : "—"}
                      </TableCell>
                      <TableCell align="right">
                        {formatRevenue(e.revenueEstimated)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Box sx={{ textAlign: "center", py: 4 }}>
              <CalendarMonth
                sx={{ fontSize: 40, color: themeColors.textMuted, mb: 1 }}
              />
              <Typography sx={{ color: themeColors.textMuted }}>
                No upcoming earnings in the next 30 days
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>

      {/* Recent Results */}
      <Card>
        <CardContent>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}>
            <CalendarMonth sx={{ color: themeColors.sage }} />
            <Typography
              variant="h6"
              sx={{ fontWeight: 600, color: themeColors.sage }}
            >
              Recent Results
            </Typography>
            <Chip
              label={`${data?.recent.length ?? 0} reports`}
              size="small"
              variant="outlined"
            />
          </Box>
          {data?.recent.length ? (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Date
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Ticker
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      EPS Est
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      EPS Actual
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Surprise
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Revenue
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.recent.map((e, i) => {
                    const surprise = surprisePercent(e.eps, e.epsEstimated);
                    const beat =
                      surprise !== null ? parseFloat(surprise) >= 0 : null;
                    return (
                      <TableRow key={`${e.symbol}-${e.date}-${i}`}>
                        <TableCell>{e.date}</TableCell>
                        <TableCell>
                          <TickerBadge symbol={e.symbol} />
                        </TableCell>
                        <TableCell align="right">
                          {e.epsEstimated !== null
                            ? `$${e.epsEstimated.toFixed(2)}`
                            : "—"}
                        </TableCell>
                        <TableCell align="right">
                          {e.eps !== null ? `$${e.eps.toFixed(2)}` : "—"}
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{
                            color:
                              beat === null
                                ? undefined
                                : beat
                                  ? themeColors.success
                                  : themeColors.error,
                            fontWeight: 600,
                          }}
                        >
                          {surprise !== null
                            ? `${parseFloat(surprise) >= 0 ? "+" : ""}${surprise}%`
                            : "—"}
                        </TableCell>
                        <TableCell align="right">
                          {formatRevenue(e.revenue)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Box sx={{ textAlign: "center", py: 4 }}>
              <Typography sx={{ color: themeColors.textMuted }}>
                No recent earnings reports
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>
    </>
  );
}
