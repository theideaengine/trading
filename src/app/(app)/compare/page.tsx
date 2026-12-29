"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Autocomplete,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { CompareArrows } from "@mui/icons-material";
import dynamic from "next/dynamic";
import FmpKeyNote from "@/components/ui/FmpKeyNote";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice, getCurrencySymbol } from "@/lib/formatCurrency";

const ComparisonChart = dynamic(
  () => import("@/components/charts/ComparisonChart"),
  { ssr: false },
);

interface SearchResult {
  ticker: string;
  name: string;
  exchange: string;
}
interface CompareResult {
  ticker: string;
  quote: {
    price: number;
    marketCap: number;
    peRatio: number | null;
    dividendYield: number | null;
    fiftyTwoWeekHigh: number;
    fiftyTwoWeekLow: number;
    currency: string;
  } | null;
  profile: {
    sector: string;
    industry: string;
    country: string;
    beta: number;
  } | null;
  ratios: {
    peRatio?: number | null;
    pbRatio?: number | null;
    returnOnEquity?: number | null;
    grossProfitMargin?: number | null;
    netProfitMargin?: number | null;
    dividendYield?: number | null;
  } | null;
}

function formatNumber(n: number, currency: string): string {
  const sign = getCurrencySymbol(currency);
  if (n >= 1e12) return `${sign}${(n / 1e12).toFixed(1)}T`;
  if (n >= 1e9) return `${sign}${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${sign}${(n / 1e6).toFixed(0)}M`;
  return `${sign}${n.toLocaleString()}`;
}

function CompareContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [ticker1, setTicker1] = useState(searchParams.get("t1") || "");
  const [ticker2, setTicker2] = useState(searchParams.get("t2") || "");
  const [ticker3, setTicker3] = useState(searchParams.get("t3") || "");
  const [options1, setOptions1] = useState<SearchResult[]>([]);
  const [options2, setOptions2] = useState<SearchResult[]>([]);
  const [options3, setOptions3] = useState<SearchResult[]>([]);
  const [results, setResults] = useState<CompareResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [comparedTickers, setComparedTickers] = useState<string[]>([]);
  const [needsKey, setNeedsKey] = useState(false);

  const searchTickers = useCallback(
    async (query: string, setter: (r: SearchResult[]) => void) => {
      if (query.length < 1) {
        setter([]);
        return;
      }
      try {
        const res = await fetch(
          `/api/stocks/search?q=${encodeURIComponent(query)}`,
        );
        const json = await res.json();
        if (json.success) setter(json.data);
      } catch {
        setter([]);
      }
    },
    [],
  );

  const handleCompare = useCallback(async () => {
    const tickers = [ticker1, ticker2, ticker3]
      .filter(Boolean)
      .map((t) => t.toUpperCase());
    if (tickers.length < 2) return;

    setLoading(true);
    try {
      const res = await fetch(`/api/compare?tickers=${tickers.join(",")}`);
      const json = await res.json();
      if (json.success) {
        setResults(json.data);
        setNeedsKey(json.needsKey === true);
        setComparedTickers(tickers);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, [ticker1, ticker2, ticker3]);

  // Auto-compare on mount if URL has tickers
  useEffect(() => {
    if (searchParams.get("t1") && searchParams.get("t2")) {
      handleCompare();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const bestValue = (
    values: (number | null | undefined)[],
    higherIsBetter = true,
  ) => {
    const nums = values.map((v) => (v != null ? v : null));
    const valid = nums.filter((v): v is number => v !== null);
    if (valid.length === 0) return -1;
    const best = higherIsBetter ? Math.max(...valid) : Math.min(...valid);
    return nums.indexOf(best);
  };

  const rows: Array<{
    label: string;
    values: (string | null)[];
    higherIsBetter?: boolean;
    rawValues?: (number | null)[];
  }> =
    results.length > 0
      ? [
          {
            label: "Price",
            values: results.map((r) =>
              r.quote ? formatPrice(r.quote.price, r.quote.currency) : null,
            ),
          },
          {
            label: "Market Cap",
            values: results.map((r) =>
              r.quote ? formatNumber(r.quote.marketCap, r.quote.currency) : null,
            ),
            rawValues: results.map((r) => r.quote?.marketCap ?? null),
            higherIsBetter: true,
          },
          {
            label: "P/E Ratio",
            values: results.map(
              (r) =>
                r.ratios?.peRatio?.toFixed(1) ??
                r.quote?.peRatio?.toFixed(1) ??
                null,
            ),
            rawValues: results.map(
              (r) => r.ratios?.peRatio ?? r.quote?.peRatio ?? null,
            ),
            higherIsBetter: false,
          },
          {
            label: "P/B Ratio",
            values: results.map((r) => r.ratios?.pbRatio?.toFixed(1) ?? null),
            rawValues: results.map((r) => r.ratios?.pbRatio ?? null),
            higherIsBetter: false,
          },
          {
            label: "ROE",
            values: results.map((r) =>
              r.ratios?.returnOnEquity != null
                ? `${(r.ratios.returnOnEquity * 100).toFixed(1)}%`
                : null,
            ),
            rawValues: results.map((r) => r.ratios?.returnOnEquity ?? null),
            higherIsBetter: true,
          },
          {
            label: "Gross Margin",
            values: results.map((r) =>
              r.ratios?.grossProfitMargin != null
                ? `${(r.ratios.grossProfitMargin * 100).toFixed(1)}%`
                : null,
            ),
            rawValues: results.map((r) => r.ratios?.grossProfitMargin ?? null),
            higherIsBetter: true,
          },
          {
            label: "Net Margin",
            values: results.map((r) =>
              r.ratios?.netProfitMargin != null
                ? `${(r.ratios.netProfitMargin * 100).toFixed(1)}%`
                : null,
            ),
            rawValues: results.map((r) => r.ratios?.netProfitMargin ?? null),
            higherIsBetter: true,
          },
          {
            label: "Div Yield",
            values: results.map((r) =>
              r.ratios?.dividendYield
                ? `${(r.ratios.dividendYield * 100).toFixed(2)}%`
                : r.quote?.dividendYield
                  ? `${(r.quote.dividendYield * 100).toFixed(2)}%`
                  : null,
            ),
            rawValues: results.map(
              (r) => r.ratios?.dividendYield ?? r.quote?.dividendYield ?? null,
            ),
            higherIsBetter: true,
          },
          {
            label: "52W High",
            values: results.map((r) =>
              r.quote ? formatPrice(r.quote.fiftyTwoWeekHigh, r.quote.currency) : null,
            ),
          },
          {
            label: "52W Low",
            values: results.map((r) =>
              r.quote ? formatPrice(r.quote.fiftyTwoWeekLow, r.quote.currency) : null,
            ),
          },
          {
            label: "Beta",
            values: results.map((r) => r.profile?.beta?.toFixed(2) ?? null),
          },
          {
            label: "Sector",
            values: results.map((r) => r.profile?.sector ?? null),
          },
          {
            label: "Country",
            values: results.map((r) => r.profile?.country ?? null),
          },
        ]
      : [];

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
          Stock Comparison
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Compare up to 3 stocks side by side
        </Typography>
      </Box>

      {/* Ticker Selection */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Grid container spacing={2} sx={{ alignItems: "center" }}>
            <Grid size={{ xs: 12, sm: 3 }}>
              <Autocomplete
                freeSolo
                options={options1}
                getOptionLabel={(o) =>
                  typeof o === "string" ? o : `${o.ticker} — ${o.name}`
                }
                filterOptions={(x) => x}
                inputValue={ticker1}
                onInputChange={(_, v) => {
                  setTicker1(v.toUpperCase());
                  searchTickers(v, setOptions1);
                }}
                onChange={(_, v) => {
                  if (v && typeof v !== "string") setTicker1(v.ticker);
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    size="small"
                    label="Ticker 1"
                    placeholder="e.g. AAPL"
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 3 }}>
              <Autocomplete
                freeSolo
                options={options2}
                getOptionLabel={(o) =>
                  typeof o === "string" ? o : `${o.ticker} — ${o.name}`
                }
                filterOptions={(x) => x}
                inputValue={ticker2}
                onInputChange={(_, v) => {
                  setTicker2(v.toUpperCase());
                  searchTickers(v, setOptions2);
                }}
                onChange={(_, v) => {
                  if (v && typeof v !== "string") setTicker2(v.ticker);
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    size="small"
                    label="Ticker 2"
                    placeholder="e.g. MSFT"
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 3 }}>
              <Autocomplete
                freeSolo
                options={options3}
                getOptionLabel={(o) =>
                  typeof o === "string" ? o : `${o.ticker} — ${o.name}`
                }
                filterOptions={(x) => x}
                inputValue={ticker3}
                onInputChange={(_, v) => {
                  setTicker3(v.toUpperCase());
                  searchTickers(v, setOptions3);
                }}
                onChange={(_, v) => {
                  if (v && typeof v !== "string") setTicker3(v.ticker);
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    size="small"
                    label="Ticker 3 (optional)"
                    placeholder="e.g. GOOGL"
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 3 }}>
              <Button
                fullWidth
                variant="contained"
                startIcon={<CompareArrows />}
                onClick={handleCompare}
                disabled={!ticker1 || !ticker2 || loading}
              >
                Compare
              </Button>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {needsKey && <FmpKeyNote what="Company profile and ratios" />}

      {loading && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      )}

      {!loading && results.length > 0 && (
        <>
          {/* Comparison Table */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell
                        sx={{ color: themeColors.textMuted, fontWeight: 600 }}
                      >
                        Metric
                      </TableCell>
                      {results.map((r) => (
                        <TableCell
                          key={r.ticker}
                          align="center"
                          sx={{
                            color: themeColors.gold,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                          onClick={() => router.push(`/stock/${r.ticker}`)}
                        >
                          {r.ticker}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((row) => {
                      const best = row.rawValues
                        ? bestValue(row.rawValues, row.higherIsBetter)
                        : -1;
                      return (
                        <TableRow key={row.label}>
                          <TableCell sx={{ color: themeColors.textSecondary }}>
                            {row.label}
                          </TableCell>
                          {row.values.map((v, i) => (
                            <TableCell
                              key={i}
                              align="center"
                              sx={{
                                fontWeight: i === best ? 700 : 400,
                                color:
                                  i === best
                                    ? themeColors.gold
                                    : themeColors.textPrimary,
                              }}
                            >
                              {v ?? "—"}
                            </TableCell>
                          ))}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          {/* Performance Chart */}
          <Card>
            <CardContent>
              <Typography
                variant="h6"
                sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
              >
                Performance Comparison
              </Typography>
              <ComparisonChart tickers={comparedTickers} />
            </CardContent>
          </Card>
        </>
      )}

      {!loading && results.length === 0 && !searchParams.get("t1") && (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <CompareArrows
            sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
          />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            Select stocks to compare
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
            Enter at least 2 tickers and click Compare
          </Typography>
        </Box>
      )}
    </>
  );
}

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <>
          <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
            <CircularProgress sx={{ color: themeColors.gold }} />
          </Box>
        </>
      }
    >
      <CompareContent />
    </Suspense>
  );
}
