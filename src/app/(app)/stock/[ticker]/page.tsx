"use client";

import { useState, useEffect, use } from "react";
import {
  Alert,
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
  ToggleButtonGroup,
  ToggleButton,
  Button,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  TrendingUp,
  TrendingDown,
  ArrowBack,
  Psychology,
  CompareArrows,
} from "@mui/icons-material";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import NewsFeed from "@/components/stock/NewsFeed";
import StockAnalysisTab from "@/components/stock/StockAnalysisTab";
import OwnershipTab from "@/components/stock/OwnershipTab";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice, getCurrencySymbol } from "@/lib/formatCurrency";

const CandlestickChart = dynamic(
  () => import("@/components/charts/CandlestickChart"),
  { ssr: false },
);
const TradingViewChart = dynamic(
  () => import("@/components/charts/TradingViewChart"),
  { ssr: false },
);

interface StockData {
  quote: {
    ticker: string;
    name: string;
    price: number;
    change: number;
    changePercent: number;
    volume: number;
    marketCap: number;
    peRatio: number | null;
    dividendYield: number | null;
    fiftyTwoWeekHigh: number;
    fiftyTwoWeekLow: number;
    currency: string;
  };
  profile: {
    companyName: string;
    sector: string;
    industry: string;
    country: string;
    description: string;
    ceo: string;
    fullTimeEmployees: string;
    website: string;
  } | null;
  ratios: {
    peRatio: number;
    pbRatio: number;
    debtEquityRatio: number;
    currentRatio: number;
    returnOnEquity: number;
    grossProfitMargin: number;
    netProfitMargin: number;
    dividendYield: number;
  } | null;
  dcfValue: number | null;
  shortInterest: {
    sharesShort: number | null;
    shortRatio: number | null;
    shortPercentOfFloat: number | null;
    sharesShortPriorMonth: number | null;
    changePct: number | null;
    asOf: string | null;
  } | null;
}

interface Financial {
  reportedCurrency?: string;
  date: string;
  revenue: number;
  grossProfit: number;
  operatingIncome: number;
  netIncome: number;
  eps: number;
  ebitda: number;
}

/** A fraction as "12.3%"; undefined (→ "N/A") when the provider sent no number — FMP omits some ratios. */
function pct(v: number | null | undefined): string | undefined {
  return typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : undefined;
}

function formatNumber(n: number, currency: string): string {
  const sign = getCurrencySymbol(currency === "GBp" ? "GBP" : currency);
  if (n >= 1e12) return `${sign}${(n / 1e12).toFixed(1)}T`;
  if (n >= 1e9) return `${sign}${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${sign}${(n / 1e6).toFixed(0)}M`;
  return n.toLocaleString();
}

function StatCard({
  label,
  value,
  subtitle,
}: {
  label: string;
  value: string;
  subtitle?: string;
}) {
  return (
    <Card>
      <CardContent>
        <Typography
          variant="caption"
          sx={{
            color: themeColors.textMuted,
          }}
        >
          {label}
        </Typography>
        <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
          {value}
        </Typography>
        {subtitle && (
          <Typography
            variant="caption"
            sx={{ color: themeColors.textSecondary }}
          >
            {subtitle}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

export default function StockPage({
  params,
}: {
  params: Promise<{ ticker: string }>;
}) {
  const { ticker } = use(params);
  const router = useRouter();
  const [data, setData] = useState<StockData | null>(null);
  const [finMessage, setFinMessage] = useState<string | null>(null);
  const [financials, setFinancials] = useState<{ income: Financial[] } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<
    "overview" | "financials" | "analysis" | "ownership" | "news"
  >("overview");
  const [chartMode, setChartMode] = useState<"tv" | "candles">("tv");
  const upper = ticker.toUpperCase();

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [stockRes, finRes] = await Promise.all([
          fetch(`/api/stocks/${upper}`),
          fetch(`/api/stocks/${upper}/financials`),
        ]);
        const stockJson = await stockRes.json();
        const finJson = await finRes.json();
        if (stockJson.success) setData(stockJson.data);
        if (finJson.success) setFinancials(finJson.data);
        else if (finJson.error) setFinMessage(finJson.error);
      } catch {
        /* silent */
      }
      setLoading(false);
    }
    load();
  }, [upper]);

  if (loading) {
    return (
      <>
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            minHeight: "60vh",
          }}
        >
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <Box sx={{ textAlign: "center", py: 8 }}>
          <Typography variant="h5" component="h1" sx={{ color: themeColors.textMuted }}>
            Stock not found: {upper}
          </Typography>
          <Button
            onClick={() => router.push("/screener")}
            startIcon={<ArrowBack />}
            sx={{ mt: 2 }}
          >
            Back to Screener
          </Button>
        </Box>
      </>
    );
  }

  const { quote, profile, ratios, dcfValue, shortInterest } = data;
  const siAsOf = shortInterest?.asOf
    ? `as of ${new Date(`${shortInterest.asOf}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} · FINRA, twice monthly`
    : "n/a — US listings only";
  const isPositive = quote.change >= 0;

  return (
    <>
      {/* Header */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 3 }}>
        <Button
          onClick={() => router.back()}
          sx={{ minWidth: "auto", color: themeColors.textSecondary }}
        >
          <ArrowBack />
        </Button>
        <Box sx={{ flex: 1 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 2 }}>
            <Typography
              variant="h4"
              sx={{ fontWeight: 600, fontFamily: "var(--font-display)" }}
            >
              {upper}
            </Typography>
            <Typography variant="h6" sx={{ color: themeColors.textSecondary }}>
              {quote.name}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5 }}>
            <Typography variant="h4" sx={{ fontWeight: 600 }}>
              {formatPrice(quote.price, quote.currency)}
            </Typography>
            <Chip
              icon={isPositive ? <TrendingUp /> : <TrendingDown />}
              label={`${isPositive ? "+" : ""}${quote.change.toFixed(2)} (${quote.changePercent.toFixed(2)}%)`}
              size="small"
              sx={{
                backgroundColor: isPositive
                  ? "rgba(110, 224, 196,0.15)"
                  : "rgba(255, 133, 147,0.15)",
                color: isPositive ? themeColors.success : themeColors.error,
                fontWeight: 600,
              }}
            />
          </Box>
        </Box>
        <Button
          variant="outlined"
          startIcon={<CompareArrows />}
          onClick={() => router.push(`/compare?t1=${upper}`)}
          sx={{ mr: 1 }}
        >
          Compare
        </Button>
        <Button
          variant="outlined"
          startIcon={<Psychology />}
          onClick={() => router.push(`/ai-analyst?ticker=${upper}`)}
        >
          AI Analyze
        </Button>
      </Box>

      {/* Key Stats */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label="Market Cap" value={formatNumber(quote.marketCap, quote.currency)} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label="P/E Ratio"
            value={quote.peRatio?.toFixed(1) || "N/A"}
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label="52W High"
            value={formatPrice(quote.fiftyTwoWeekHigh, quote.currency)}
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label="52W Low"
            value={formatPrice(quote.fiftyTwoWeekLow, quote.currency)}
          />
        </Grid>
        {dcfValue != null && dcfValue > 0 && (
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard
              label="DCF Fair Value"
              value={formatPrice(dcfValue, quote.currency)}
              subtitle={dcfValue > quote.price ? "Undervalued" : "Overvalued"}
            />
          </Grid>
        )}
        {quote.dividendYield != null && quote.dividendYield > 0 && (
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard
              label="Div Yield"
              value={`${(quote.dividendYield * 100).toFixed(2)}%`}
            />
          </Grid>
        )}
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label="Volume" value={quote.volume.toLocaleString()} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label="Short % of float"
            value={
              shortInterest?.shortPercentOfFloat != null
                ? `${(shortInterest.shortPercentOfFloat * 100).toFixed(2)}%`
                : "n/a"
            }
            subtitle={
              shortInterest?.changePct != null
                ? `${shortInterest.changePct >= 0 ? "+" : ""}${shortInterest.changePct.toFixed(1)}% shares short vs prior month · ${siAsOf}`
                : siAsOf
            }
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard
            label="Days to cover"
            value={shortInterest?.shortRatio != null ? shortInterest.shortRatio.toFixed(2) : "n/a"}
            subtitle={
              shortInterest?.sharesShort != null
                ? `${(shortInterest.sharesShort / 1e6).toFixed(1)}M shares short · ${siAsOf}`
                : siAsOf
            }
          />
        </Grid>
        {profile && (
          <Grid size={{ xs: 6, md: 3 }}>
            <StatCard
              label="Sector"
              value={profile.sector}
              subtitle={profile.industry}
            />
          </Grid>
        )}
      </Grid>

      {/* Price Chart */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 1,
              mb: 1.5,
            }}
          >
            <Typography
              variant="h6"
              sx={{ fontWeight: 600, color: themeColors.gold }}
            >
              Price Chart
            </Typography>
            <ToggleButtonGroup
              size="small"
              value={chartMode}
              exclusive
              onChange={(_, v) => v && setChartMode(v)}
            >
              <ToggleButton value="tv">TradingView</ToggleButton>
              <ToggleButton value="candles">Candles</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          {chartMode === "tv" ? (
            <TradingViewChart symbol={upper} height={480} />
          ) : (
            <CandlestickChart ticker={upper} />
          )}
        </CardContent>
      </Card>

      {/* Tabs */}
      <ToggleButtonGroup
        value={tab}
        exclusive
        onChange={(_, v) => v && setTab(v)}
        sx={{ mb: 3 }}
      >
        <ToggleButton value="overview">Overview</ToggleButton>
        <ToggleButton value="financials">Financials</ToggleButton>
        <ToggleButton value="analysis">Analysis</ToggleButton>
        <ToggleButton value="ownership">Ownership</ToggleButton>
        <ToggleButton value="news">News</ToggleButton>
      </ToggleButtonGroup>

      {tab === "overview" && (
        <Grid container spacing={3}>
          {/* Company Info */}
          {profile && (
            <Grid size={{ xs: 12, md: 8 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="h6"
                    sx={{ fontWeight: 600, mb: 1, color: themeColors.gold }}
                  >
                    About
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary, lineHeight: 1.8 }}
                  >
                    {profile.description?.slice(0, 500)}
                    {profile.description?.length > 500 ? "..." : ""}
                  </Typography>
                  <Box
                    sx={{ display: "flex", gap: 2, mt: 2, flexWrap: "wrap" }}
                  >
                    {profile.ceo && (
                      <Chip
                        label={`CEO: ${profile.ceo}`}
                        size="small"
                        variant="outlined"
                      />
                    )}
                    {profile.country && (
                      <Chip
                        label={profile.country}
                        size="small"
                        variant="outlined"
                      />
                    )}
                    {profile.fullTimeEmployees && (
                      <Chip
                        label={`${Number(profile.fullTimeEmployees).toLocaleString()} employees`}
                        size="small"
                        variant="outlined"
                      />
                    )}
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          )}

          {/* Key Ratios */}
          {ratios && (
            <Grid size={{ xs: 12, md: 4 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="h6"
                    sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
                  >
                    Key Ratios
                  </Typography>
                  {[
                    ["P/E", ratios.peRatio?.toFixed(1)],
                    ["P/B", ratios.pbRatio?.toFixed(1)],
                    // No row rather than a permanent "N/A" when neither source has it.
                    ...(typeof ratios.returnOnEquity === "number" ? [["ROE", pct(ratios.returnOnEquity)]] : []),
                    ["D/E", ratios.debtEquityRatio?.toFixed(2)],
                    ["Current Ratio", ratios.currentRatio?.toFixed(2)],
                    ["Gross Margin", pct(ratios.grossProfitMargin)],
                    ["Net Margin", pct(ratios.netProfitMargin)],
                  ].map(([label, value]) => (
                    <Box
                      key={label}
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        py: 0.8,
                        borderBottom: "1px solid rgba(180, 214, 240,0.08)",
                      }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ color: themeColors.textSecondary }}
                      >
                        {label}
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {value || "N/A"}
                      </Typography>
                    </Box>
                  ))}
                </CardContent>
              </Card>
            </Grid>
          )}
        </Grid>
      )}

      {tab === "financials" && !financials && (
        <Alert severity="info">{finMessage ?? "No financial statements are available for this symbol."}</Alert>
      )}

      {tab === "financials" && financials && (
        <Card>
          <CardContent>
            <Typography
              variant="h6"
              sx={{ fontWeight: 600, mb: 2, color: themeColors.gold }}
            >
              Income Statement
            </Typography>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Year
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Revenue
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Gross Profit
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Net Income
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      EPS
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(financials.income ?? []).map((row) => (
                    <TableRow key={row.date}>
                      <TableCell>{row.date.slice(0, 4)}</TableCell>
                      <TableCell>{formatNumber(row.revenue, row.reportedCurrency ?? quote.currency)}</TableCell>
                      <TableCell>{formatNumber(row.grossProfit, row.reportedCurrency ?? quote.currency)}</TableCell>
                      <TableCell
                        sx={{
                          color:
                            row.netIncome >= 0
                              ? themeColors.success
                              : themeColors.error,
                        }}
                      >
                        {formatNumber(row.netIncome, row.reportedCurrency ?? quote.currency)}
                      </TableCell>
                      <TableCell>{row.eps == null ? "—" : formatPrice(row.eps, row.reportedCurrency ?? quote.currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      )}

      {tab === "analysis" && <StockAnalysisTab ticker={upper} />}

      {tab === "ownership" && <OwnershipTab ticker={upper} />}

      {tab === "news" && <NewsFeed ticker={upper} />}
    </>
  );
}
