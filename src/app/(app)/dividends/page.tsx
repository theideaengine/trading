"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Payments } from "@mui/icons-material";
import FmpKeyNote from "@/components/ui/FmpKeyNote";
import { themeColors } from "@/lib/theme-constants";

interface DivHolding {
  ticker: string;
  shares: number;
  price: number;
  annualDivPerShare: number;
  yieldPct: number;
  annualIncome: number;
}
interface UpcomingDiv {
  date: string;
  ticker: string;
  amount: number;
  paymentDate: string;
  sharesHeld: number;
  expectedPayout: number;
}
interface RecentPayout {
  date: string;
  ticker: string;
  amount: number;
  shares: number;
  payout: number;
}
interface DividendData {
  upcoming: UpcomingDiv[];
  holdings: DivHolding[];
  annualEstimate: number;
  recentPayouts: RecentPayout[];
}

function formatUSD(n: number) {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

export default function DividendsPage() {
  const router = useRouter();
  const [data, setData] = useState<DividendData | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsKey, setNeedsKey] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/dividends");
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

  if (!data || (data.holdings.length === 0 && data.upcoming.length === 0)) {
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
            Dividends
          </Typography>
        </Box>
        {needsKey && <FmpKeyNote what="Upcoming and recent dividend dates" />}
        <Box sx={{ textAlign: "center", py: 8 }}>
          <Payments
            sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
          />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            No dividend data available
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
            Import a portfolio with dividend-paying stocks
          </Typography>
        </Box>
      </>
    );
  }

  const monthlyAvg = data.annualEstimate / 12;
  const divStockCount = data.holdings.length;
  const avgYield =
    divStockCount > 0
      ? data.holdings.reduce((s, h) => s + h.yieldPct, 0) / divStockCount
      : 0;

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
          Dividends
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Dividend income tracking and calendar
        </Typography>
      </Box>

      {/* Summary Cards */}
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
                Annual Income Est.
              </Typography>
              <Typography
                variant="h5"
                sx={{ fontWeight: 600, mt: 0.5, color: themeColors.success }}
              >
                {formatUSD(data.annualEstimate)}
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
                Monthly Average
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
                {formatUSD(monthlyAvg)}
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
                Dividend Stocks
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
                {divStockCount}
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
                Avg Yield
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
                {avgYield.toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Grid container spacing={3}>
        {/* Upcoming Ex-Dates */}
        {data.upcoming.length > 0 && (
          <Grid size={12}>
            <Card>
              <CardContent>
                <Typography
                  variant="h6"
                  sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
                >
                  Upcoming Ex-Dates
                </Typography>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ color: themeColors.textMuted }}>
                          Ex-Date
                        </TableCell>
                        <TableCell sx={{ color: themeColors.textMuted }}>
                          Ticker
                        </TableCell>
                        <TableCell
                          sx={{ color: themeColors.textMuted }}
                          align="right"
                        >
                          Amount/Share
                        </TableCell>
                        <TableCell sx={{ color: themeColors.textMuted }}>
                          Payment Date
                        </TableCell>
                        <TableCell
                          sx={{ color: themeColors.textMuted }}
                          align="right"
                        >
                          Shares Held
                        </TableCell>
                        <TableCell
                          sx={{ color: themeColors.textMuted }}
                          align="right"
                        >
                          Expected Payout
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {data.upcoming.map((d, i) => (
                        <TableRow key={`${d.ticker}-${d.date}-${i}`} hover>
                          <TableCell>{d.date}</TableCell>
                          <TableCell>
                            <Typography
                              sx={{
                                fontWeight: 600,
                                color: themeColors.gold,
                                cursor: "pointer",
                                "&:hover": { textDecoration: "underline" },
                              }}
                              onClick={() => router.push(`/stock/${d.ticker}`)}
                            >
                              {d.ticker}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            ${d.amount.toFixed(4)}
                          </TableCell>
                          <TableCell>{d.paymentDate || "TBD"}</TableCell>
                          <TableCell align="right">
                            {d.sharesHeld.toFixed(2)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ color: themeColors.success, fontWeight: 600 }}
                          >
                            {formatUSD(d.expectedPayout)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </Grid>
        )}

        {/* Holdings Yield Table */}
        <Grid size={12}>
          <Card>
            <CardContent>
              <Typography
                variant="h6"
                sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
              >
                Dividend Holdings
              </Typography>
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
                        Shares
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Price
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Annual Div/Share
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Yield %
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Annual Income
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.holdings.map((h) => (
                      <TableRow
                        key={h.ticker}
                        hover
                        sx={{ cursor: "pointer" }}
                        onClick={() => router.push(`/stock/${h.ticker}`)}
                      >
                        <TableCell>
                          <Typography
                            sx={{ fontWeight: 600, color: themeColors.gold }}
                          >
                            {h.ticker}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          {h.shares.toFixed(2)}
                        </TableCell>
                        <TableCell align="right">
                          ${h.price.toFixed(2)}
                        </TableCell>
                        <TableCell align="right">
                          ${h.annualDivPerShare.toFixed(4)}
                        </TableCell>
                        <TableCell align="right">
                          {h.yieldPct.toFixed(2)}%
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{ color: themeColors.success, fontWeight: 600 }}
                        >
                          {formatUSD(h.annualIncome)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </Grid>

        {/* Recent Payouts */}
        {data.recentPayouts.length > 0 && (
          <Grid size={12}>
            <Card>
              <CardContent>
                <Typography
                  variant="h6"
                  sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
                >
                  Recent Payouts (Last 90 Days)
                </Typography>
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
                          Amount/Share
                        </TableCell>
                        <TableCell
                          sx={{ color: themeColors.textMuted }}
                          align="right"
                        >
                          Shares
                        </TableCell>
                        <TableCell
                          sx={{ color: themeColors.textMuted }}
                          align="right"
                        >
                          Total Payout
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {data.recentPayouts.map((p, i) => (
                        <TableRow key={`${p.ticker}-${p.date}-${i}`} hover>
                          <TableCell>{p.date}</TableCell>
                          <TableCell>
                            <Typography
                              sx={{
                                fontWeight: 600,
                                color: themeColors.gold,
                                cursor: "pointer",
                                "&:hover": { textDecoration: "underline" },
                              }}
                              onClick={() => router.push(`/stock/${p.ticker}`)}
                            >
                              {p.ticker}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            ${p.amount.toFixed(4)}
                          </TableCell>
                          <TableCell align="right">
                            {p.shares.toFixed(2)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ color: themeColors.success, fontWeight: 600 }}
                          >
                            {formatUSD(p.payout)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </Grid>
        )}
      </Grid>
    </>
  );
}
