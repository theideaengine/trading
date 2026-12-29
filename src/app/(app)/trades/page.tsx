"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  SwapHoriz,
  NavigateBefore,
  NavigateNext,
  FileDownload,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

interface Trade {
  id: string;
  ticker: string;
  side: string;
  shares: number;
  price: number;
  fees: number;
  currency: string;
  executedAt: string;
  portfolio: { name: string; broker: string };
}
interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export default function TradesPage() {
  const router = useRouter();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [ticker, setTicker] = useState("");
  const [side, setSide] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const loadTrades = async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "25" });
      if (ticker) params.set("ticker", ticker);
      if (side) params.set("side", side);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/trades?${params}`);
      const json = await res.json();
      if (json.success) {
        setTrades(json.data.trades);
        setPagination(json.data.pagination);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  };

  useEffect(() => {
    loadTrades();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSearch = () => loadTrades(1);

  return (
    <>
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
            Trade History
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            All executed trades across portfolios
          </Typography>
        </Box>
        <Button
          variant="outlined"
          startIcon={<FileDownload />}
          href="/api/trades/export"
          download
        >
          Export CSV
        </Button>
      </Box>

      {/* Filters */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Grid container spacing={2} sx={{ alignItems: "center" }}>
            <Grid size={{ xs: 12, sm: 3 }}>
              <TextField
                fullWidth
                size="small"
                label="Ticker"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                placeholder="e.g. AAPL"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 2 }}>
              <FormControl fullWidth size="small">
                <InputLabel>Side</InputLabel>
                <Select
                  value={side}
                  onChange={(e) => setSide(e.target.value)}
                  label="Side"
                >
                  <MenuItem value="">All</MenuItem>
                  <MenuItem value="BUY">Buy</MenuItem>
                  <MenuItem value="SELL">Sell</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 6, sm: 2.5 }}>
              <TextField
                fullWidth
                size="small"
                label="From"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 2.5 }}>
              <TextField
                fullWidth
                size="small"
                label="To"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 2 }}>
              <Button fullWidth variant="contained" onClick={handleSearch}>
                Search
              </Button>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {/* Trades Table */}
      <Card>
        <CardContent>
          {loading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
              <CircularProgress sx={{ color: themeColors.gold }} />
            </Box>
          ) : trades.length > 0 ? (
            <>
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
                        Side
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
                        Fees
                      </TableCell>
                      <TableCell
                        sx={{ color: themeColors.textMuted }}
                        align="right"
                      >
                        Total
                      </TableCell>
                      <TableCell sx={{ color: themeColors.textMuted }}>
                        Portfolio
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {trades.map((trade) => {
                      const total =
                        trade.shares * trade.price +
                        (trade.side === "BUY" ? trade.fees : -trade.fees);
                      return (
                        <TableRow key={trade.id} hover>
                          <TableCell>
                            {new Date(trade.executedAt).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            <Typography
                              sx={{
                                fontWeight: 600,
                                color: themeColors.gold,
                                cursor: "pointer",
                                "&:hover": { textDecoration: "underline" },
                              }}
                              onClick={() =>
                                router.push(`/stock/${trade.ticker}`)
                              }
                            >
                              {trade.ticker}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Chip
                              label={trade.side.toUpperCase()}
                              size="small"
                              sx={{
                                fontWeight: 600,
                                fontSize: "0.75rem",
                                backgroundColor:
                                  trade.side.toUpperCase() === "BUY"
                                    ? "rgba(110, 224, 196,0.15)"
                                    : "rgba(255, 133, 147,0.15)",
                                color:
                                  trade.side.toUpperCase() === "BUY"
                                    ? themeColors.success
                                    : themeColors.error,
                              }}
                            />
                          </TableCell>
                          <TableCell align="right">
                            {trade.shares.toFixed(2)}
                          </TableCell>
                          <TableCell align="right">
                            {formatPrice(trade.price, trade.currency)}
                          </TableCell>
                          <TableCell align="right">
                            {formatPrice(trade.fees, trade.currency)}
                          </TableCell>
                          <TableCell align="right">
                            {formatPrice(total, trade.currency)}
                          </TableCell>
                          <TableCell>
                            <Typography
                              variant="caption"
                              sx={{ color: themeColors.textSecondary }}
                            >
                              {trade.portfolio.name}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* Pagination */}
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  mt: 2,
                }}
              >
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.textMuted }}
                >
                  {pagination.total} trade{pagination.total !== 1 ? "s" : ""}{" "}
                  total
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <Button
                    size="small"
                    disabled={pagination.page <= 1}
                    onClick={() => loadTrades(pagination.page - 1)}
                    startIcon={<NavigateBefore />}
                  >
                    Prev
                  </Button>
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    Page {pagination.page} of {pagination.totalPages}
                  </Typography>
                  <Button
                    size="small"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => loadTrades(pagination.page + 1)}
                    endIcon={<NavigateNext />}
                  >
                    Next
                  </Button>
                </Box>
              </Box>
            </>
          ) : (
            <Box sx={{ textAlign: "center", py: 6 }}>
              <SwapHoriz
                sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
              />
              <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
                No trades found
              </Typography>
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                Import a portfolio to see trade history
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>
    </>
  );
}
