"use client";

import { useState, useCallback, useRef } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  CircularProgress,
  Chip,
  ToggleButton,
  ToggleButtonGroup,
  Autocomplete,
} from "@mui/material";
import { Timeline, TrendingUp, TrendingDown } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

interface OptionContract {
  strike: number;
  lastPrice: number;
  change: number;
  percentChange: number;
  volume: number;
  openInterest: number;
  impliedVolatility: number;
  inTheMoney: boolean;
  expiration: string;
}

interface OptionsData {
  expiryDates: string[];
  calls: OptionContract[];
  puts: OptionContract[];
  underlyingPrice: number;
}

interface SearchResult {
  ticker: string;
  name: string;
  exchange: string;
  type: string;
}

function formatNumber(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}

function formatIV(iv: number): string {
  return `${(iv * 100).toFixed(1)}%`;
}

// One-click tickers (liquid optionable names).
const QUICK_TICKERS = ["NVDA", "AMD", "TSLA", "AAPL", "MSFT", "META", "AMZN", "GOOGL"];

export default function OptionsPage() {
  const [ticker, setTicker] = useState("");
  const [searchOptions, setSearchOptions] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [data, setData] = useState<OptionsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedExpiry, setSelectedExpiry] = useState<string>("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchOptions = useCallback(async (symbol: string, date?: string) => {
    if (!symbol) return;
    setLoading(true);
    try {
      const params = date ? `?date=${date}` : "";
      const res = await fetch(`/api/options/${symbol}${params}`);
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        if (!date && json.data.expiryDates.length > 0) {
          setSelectedExpiry(json.data.expiryDates[0]);
        }
      } else {
        setData(null);
      }
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSearch = useCallback((query: string) => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (query.length < 1) {
      setSearchOptions([]);
      return;
    }
    setSearchLoading(true);
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/stocks/search?q=${encodeURIComponent(query)}`,
        );
        const json = await res.json();
        if (json.success) setSearchOptions(json.data);
      } catch {
        // Silent fail
      } finally {
        setSearchLoading(false);
      }
    }, 300);
  }, []);

  const handleExpiryChange = useCallback(
    (_: React.MouseEvent<HTMLElement>, newExpiry: string | null) => {
      if (newExpiry && ticker) {
        setSelectedExpiry(newExpiry);
        fetchOptions(ticker, newExpiry);
      }
    },
    [ticker, fetchOptions],
  );

  // Stats calculations
  const totalCallVolume =
    data?.calls.reduce((sum, c) => sum + c.volume, 0) ?? 0;
  const totalPutVolume = data?.puts.reduce((sum, p) => sum + p.volume, 0) ?? 0;
  const totalCallOI =
    data?.calls.reduce((sum, c) => sum + c.openInterest, 0) ?? 0;
  const totalPutOI =
    data?.puts.reduce((sum, p) => sum + p.openInterest, 0) ?? 0;
  const putCallRatio =
    totalCallVolume > 0 ? (totalPutVolume / totalCallVolume).toFixed(2) : "N/A";

  const headerCellSx = {
    color: themeColors.textSecondary,
    fontWeight: 600,
    fontSize: "0.8125rem",
    borderBottom: `1px solid ${themeColors.line}`,
  };

  const renderTable = (contracts: OptionContract[], type: "calls" | "puts") => (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell sx={headerCellSx}>Strike</TableCell>
            <TableCell sx={headerCellSx} align="right">
              Last
            </TableCell>
            <TableCell sx={headerCellSx} align="right">
              Chg
            </TableCell>
            <TableCell sx={headerCellSx} align="right">
              Vol
            </TableCell>
            <TableCell sx={headerCellSx} align="right">
              OI
            </TableCell>
            <TableCell sx={headerCellSx} align="right">
              IV
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {contracts.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={6}
                sx={{
                  textAlign: "center",
                  py: 4,
                  color: themeColors.textMuted,
                }}
              >
                No {type} available
              </TableCell>
            </TableRow>
          ) : (
            contracts.map((c, i) => (
              <TableRow
                key={`${type}-${c.strike}-${i}`}
                sx={{
                  backgroundColor: c.inTheMoney
                    ? "rgba(255, 138, 102,0.08)"
                    : "transparent",
                  "&:hover": { backgroundColor: "rgba(255, 138, 102,0.05)" },
                }}
              >
                <TableCell>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    <Typography
                      sx={{
                        fontWeight: 600,
                        color: c.inTheMoney
                          ? themeColors.gold
                          : themeColors.textPrimary,
                        fontSize: "0.85rem",
                      }}
                    >
                      ${c.strike.toFixed(2)}
                    </Typography>
                    {c.inTheMoney && (
                      <Chip
                        label="ITM"
                        size="small"
                        sx={{
                          height: 18,
                          fontSize: "0.75rem",
                          backgroundColor: "rgba(255, 138, 102,0.15)",
                          color: themeColors.gold,
                        }}
                      />
                    )}
                  </Box>
                </TableCell>
                <TableCell align="right" sx={{ fontSize: "0.85rem" }}>
                  ${c.lastPrice.toFixed(2)}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{
                    fontSize: "0.85rem",
                    color:
                      c.change > 0
                        ? themeColors.success
                        : c.change < 0
                          ? themeColors.error
                          : themeColors.textSecondary,
                  }}
                >
                  {c.change > 0 ? "+" : ""}
                  {c.change.toFixed(2)}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{ fontSize: "0.85rem", color: themeColors.textSecondary }}
                >
                  {formatNumber(c.volume)}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{ fontSize: "0.85rem", color: themeColors.textSecondary }}
                >
                  {formatNumber(c.openInterest)}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{ fontSize: "0.85rem", color: themeColors.textSecondary }}
                >
                  {formatIV(c.impliedVolatility)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );

  return (
    <>
      {/* Header */}
      <Box sx={{ mb: 3 }}>
        <Typography
          variant="h4"
          sx={{
            fontWeight: 600,
            mb: 0.5,
            color: "var(--ink)",
              fontFamily: "var(--font-display)",

          }}
        >
          Options Chain
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          View options chains with calls, puts, and key metrics
        </Typography>
      </Box>
      {/* Ticker Search */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Autocomplete
            freeSolo
            options={searchOptions}
            getOptionLabel={(option) =>
              typeof option === "string"
                ? option
                : `${option.ticker} - ${option.name}`
            }
            loading={searchLoading}
            onInputChange={(_, value) => handleSearch(value)}
            onChange={(_, value) => {
              if (!value) return;
              // Object = picked from the dropdown; string = typed + Enter
              // (freeSolo). Accept both so Enter on a valid ticker also loads.
              if (typeof value === "string") {
                const t = value.trim().toUpperCase().replace(/[^A-Z0-9.]/g, "");
                if (!t) return;
                setTicker(t);
                setSelectedExpiry("");
                fetchOptions(t);
              } else {
                setTicker(value.ticker);
                setSelectedExpiry("");
                fetchOptions(value.ticker);
              }
            }}
            renderOption={(props, option) => {
              if (typeof option === "string") return null;
              const { key, ...rest } =
                props as React.HTMLAttributes<HTMLLIElement> & { key: string };
              return (
                <li key={key} {...rest}>
                  <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                    <Typography
                      sx={{ fontWeight: 600, color: themeColors.gold }}
                    >
                      {option.ticker}
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{ color: themeColors.textSecondary }}
                    >
                      {option.name}
                    </Typography>
                    <Chip
                      label={option.exchange}
                      size="small"
                      sx={{ ml: "auto", fontSize: "0.75rem" }}
                    />
                  </Box>
                </li>
              );
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Search Ticker"
                placeholder="e.g. AAPL, TSLA, NVDA"
                size="small"
                slotProps={{
                  ...params.slotProps,

                  input: {
                    ...params.slotProps.input,
                    startAdornment: (
                      <>
                        <Timeline sx={{ color: themeColors.gold, mr: 1 }} />
                        {params.slotProps.input.startAdornment}
                      </>
                    ),
                  }
                }}
              />
            )}
          />
          <Box sx={{ display: "flex", gap: 0.75, mt: 1.5, flexWrap: "wrap", alignItems: "center" }}>
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              Quick:
            </Typography>
            {QUICK_TICKERS.map((t) => (
              <Chip
                key={t}
                label={t}
                size="small"
                onClick={() => {
                  setTicker(t);
                  setSelectedExpiry("");
                  fetchOptions(t);
                }}
                sx={{
                  cursor: "pointer",
                  fontWeight: 600,
                  bgcolor: "rgba(255, 138, 102,0.10)",
                  color: themeColors.gold,
                }}
              />
            ))}
          </Box>
        </CardContent>
      </Card>
      {/* No ticker selected state */}
      {!ticker && !loading && (
        <Card>
          <CardContent>
            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                py: 6,
              }}
            >
              <Timeline
                sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
              />
              <Typography sx={{ color: themeColors.textMuted }}>
                Search for a ticker to view its options chain
              </Typography>
            </Box>
          </CardContent>
        </Card>
      )}
      {/* Loading */}
      {loading && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      )}
      {/* Options data */}
      {data && !loading && (
        <>
          {/* Underlying price */}
          <Box sx={{ mb: 2, display: "flex", alignItems: "center", gap: 1 }}>
            <Typography
              variant="h5"
              sx={{ fontWeight: 600, color: themeColors.gold }}
            >
              {ticker}
            </Typography>
            <Typography
              variant="h5"
              sx={{ fontWeight: 600, color: themeColors.textPrimary }}
            >
              ${data.underlyingPrice.toFixed(2)}
            </Typography>
          </Box>

          {/* Stats bar */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Box
                sx={{
                  display: "flex",
                  gap: 4,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <TrendingUp
                    sx={{ fontSize: 18, color: themeColors.success }}
                  />
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    Call Vol:
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {formatNumber(totalCallVolume)}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <TrendingDown
                    sx={{ fontSize: 18, color: themeColors.error }}
                  />
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    Put Vol:
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {formatNumber(totalPutVolume)}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    Total OI:
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {formatNumber(totalCallOI + totalPutOI)}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    P/C Ratio:
                  </Typography>
                  <Chip
                    label={putCallRatio}
                    size="small"
                    sx={{
                      fontWeight: 600,
                      backgroundColor:
                        putCallRatio !== "N/A" && parseFloat(putCallRatio) > 1
                          ? "rgba(255, 133, 147,0.15)"
                          : "rgba(110, 224, 196,0.15)",
                      color:
                        putCallRatio !== "N/A" && parseFloat(putCallRatio) > 1
                          ? themeColors.error
                          : themeColors.success,
                    }}
                  />
                </Box>
              </Box>
            </CardContent>
          </Card>

          {/* Expiry date selector */}
          {data.expiryDates.length > 0 && (
            <Box sx={{ mb: 3 }}>
              <Typography
                variant="body2"
                sx={{ color: themeColors.textSecondary, mb: 1 }}
              >
                Expiration Date
              </Typography>
              <ToggleButtonGroup
                value={selectedExpiry}
                exclusive
                onChange={handleExpiryChange}
                size="small"
                sx={{
                  flexWrap: "wrap",
                  gap: 0.5,
                  "& .MuiToggleButton-root": {
                    border: "1px solid rgba(180, 214, 240, 0.06)",
                    borderRadius: "8px !important",
                    color: themeColors.textSecondary,
                    fontSize: "0.8rem",
                    px: 2,
                    py: 0.5,
                    "&.Mui-selected": {
                      backgroundColor: "rgba(255, 138, 102, 0.15)",
                      color: themeColors.gold,
                      borderColor: "rgba(255, 138, 102, 0.3)",
                      "&:hover": {
                        backgroundColor: "rgba(255, 138, 102, 0.2)",
                      },
                    },
                    "&:hover": {
                      backgroundColor: "rgba(180, 214, 240, 0.06)",
                    },
                  },
                }}
              >
                {data.expiryDates.map((date) => (
                  <ToggleButton key={date} value={date}>
                    {date}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Box>
          )}

          {/* Two-column: Calls | Puts */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
              gap: 2,
            }}
          >
            {/* Calls */}
            <Card>
              <CardContent sx={{ p: 0, "&:last-child": { pb: 0 } }}>
                <Box
                  sx={{
                    px: 2,
                    py: 1.5,
                    borderBottom: "1px solid rgba(180, 214, 240, 0.06)",
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                  }}
                >
                  <TrendingUp
                    sx={{ fontSize: 20, color: themeColors.success }}
                  />
                  <Typography sx={{ fontWeight: 600 }}>Calls</Typography>
                  <Chip
                    label={data.calls.length}
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: "0.75rem",
                      backgroundColor: "rgba(110, 224, 196,0.15)",
                      color: themeColors.success,
                    }}
                  />
                </Box>
                {renderTable(data.calls, "calls")}
              </CardContent>
            </Card>

            {/* Puts */}
            <Card>
              <CardContent sx={{ p: 0, "&:last-child": { pb: 0 } }}>
                <Box
                  sx={{
                    px: 2,
                    py: 1.5,
                    borderBottom: "1px solid rgba(180, 214, 240, 0.06)",
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                  }}
                >
                  <TrendingDown
                    sx={{ fontSize: 20, color: themeColors.error }}
                  />
                  <Typography sx={{ fontWeight: 600 }}>Puts</Typography>
                  <Chip
                    label={data.puts.length}
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: "0.75rem",
                      backgroundColor: "rgba(255, 133, 147,0.15)",
                      color: themeColors.error,
                    }}
                  />
                </Box>
                {renderTable(data.puts, "puts")}
              </CardContent>
            </Card>
          </Box>
        </>
      )}
    </>
  );
}
