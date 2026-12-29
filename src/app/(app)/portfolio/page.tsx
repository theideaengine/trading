"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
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
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  Upload,
  FileDownload,
  AccountBalance,
  PieChart as PieIcon,
  TrendingUp,
  TrendingDown,
  CurrencyExchange,
  AutoFixHigh,
  Add,
  Edit,
  Delete,
  AddCircleOutlined,
  Refresh,
  Sync,
} from "@mui/icons-material";
import IconButton from "@mui/material/IconButton";
import {
  DynamicPieChart as PieChart,
  DynamicPie as Pie,
  DynamicResponsiveContainer as ResponsiveContainer,
  DynamicTooltip as Tooltip,
} from "@/components/charts/DynamicCharts";
// Cell is imported directly: recharts matches it by type, a dynamic wrapper
// is not recognised and the pie renders all-grey.
import { Cell } from "recharts";
import FmpKeyNote from "@/components/ui/FmpKeyNote";
import { themeColors } from "@/lib/theme-constants";
import { useUpcomingEarnings } from "@/lib/useUpcomingEarnings";
import EarningsBadge from "@/components/ui/EarningsBadge";
import RulesChecklist from "./components/RulesChecklist";
import {
  formatCurrency,
  formatCurrencyCompact,
  getCurrencySymbol,
} from "@/lib/formatCurrency";
import { isMinorUnit } from "@/lib/services/fxUnits";
import { useBaseCurrency } from "@/components/ui/BaseCurrency";

interface EnrichedPosition {
  id: string;
  ticker: string;
  shares: number;
  avgCost: number;
  currency: string;
  /** Raw stored P&L for manual positions (account currency); null otherwise. */
  unrealizedPnl: number | null;
  currentPrice: number;
  marketValue: number;
  costBasis: number;
  unrealizedPL: number;
  unrealizedPLPercent: number;
  dailyChange: number;
  dailyChangePercent: number;
  positionCurrency: string;
  /** True when no FX rate was available — value shown in native currency
   * and left out of every total. */
  fxMissing?: boolean;
  /** No quote of this listing and no broker value: nothing to show as price, value or profit. */
  unpriced?: boolean;
  convertedMarketValue: number | null;
  convertedCostBasis: number | null;
  convertedUnrealizedPL: number | null;
  sector: string | null;
  industry: string | null;
}
interface EnrichedPortfolio {
  id: string;
  name: string;
  broker: string;
  baseCurrency: string;
  positions: EnrichedPosition[];
  importedAt: string | null;
  // Account-level numbers — only populated for manual (broker="manual") books.
  cash: number | null;
  accountValue: number | null;
  marginUsed: number | null;
  healthPct: number | null;
  // Currency for the account-level numbers; falls back to baseCurrency.
  accountCurrency: string | null;
  // Banked/realized P&L (sum of closed lots), account currency; null if none.
  realizedGain: number | null;
  // Net deposits, total interest/financing paid, and TRUE return vs deposits.
  netDeposits: number | null;
  interestPaid: number | null;
  trueReturn: number | null;
  totalMarketValue: number;
  totalCostBasis: number;
  totalUnrealizedPL: number;
  totalUnrealizedPLPercent: number;
  totalDailyChange: number;
  totalConvertedMarketValue: number;
  totalConvertedCostBasis: number;
  totalConvertedUnrealizedPL: number;
  totalConvertedUnrealizedPLPercent: number;
  /** "accountValue" for manual books, "positions" for live ones. */
  valueSource?: "accountValue" | "positions" | "none";
  value?: number | null;
  includedInTotals?: boolean;
  exclusions?: string[];
}
/** Cross-portfolio totals — always in the base currency, FX-less rows excluded server-side. */
interface LiveTotals {
  currency: string;
  value: number;
  costBasis: number;
  unrealizedPL: number;
  unrealizedPLPercent: number;
  dailyChange: number;
  realized: number;
  exposure: number;
  portfoliosCounted: number;
  portfoliosExcluded: number;
}
interface BreakdownEntry {
  name: string;
  holdings: number;
  marketValue: number;
  percentage: number;
  tickers: string[];
}
interface Breakdown {
  sectors: BreakdownEntry[];
  countries: BreakdownEntry[];
  totalMarketValue: number;
}

// Eight different colours from the app's palette: coral, sea, sage, amber, then lighter and deeper steps.
const COLORS = ["#ff8a66", "#6cc9da", "#8fcbb4", "#f2c46b", "#ffb199", "#3aa0b5", "#b4dccd", "#bccddb"];

const CURRENCIES = ["USD", "EUR", "GBP"] as const;

function plColor(value: number) {
  return value >= 0 ? themeColors.success : themeColors.error;
}

/** Per-share price in its own currency. Pence ("GBp") is shown as pence —
 * formatting it as GBP would read 100x too high. */
function unitPrice(n: number, ccy: string) {
  if (isMinorUnit(ccy)) return `${n.toFixed(2)}p`;
  return formatCurrency(n, ccy || "USD");
}

export default function PortfolioPage() {
  const router = useRouter();
  const baseCurrency: string = useBaseCurrency();
  const earningsMap = useUpcomingEarnings();
  const [portfolios, setPortfolios] = useState<EnrichedPortfolio[]>([]);
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const [breakdownNeedsKey, setBreakdownNeedsKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [broker, setBroker] = useState("trading212");
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [fxWarnings, setFxWarnings] = useState<string[]>([]);
  const [totals, setTotals] = useState<LiveTotals | null>(null);

  // ── Manual portfolio + position management ──────────────────────────────────
  const [newPfOpen, setNewPfOpen] = useState(false);
  const [pfForm, setPfForm] = useState({
    name: "",
    baseCurrency,
    accountValue: "",
    cash: "",
    marginUsed: "",
    healthPct: "",
    netDeposits: "",
    interestPaid: "",
  });
  const [savingPf, setSavingPf] = useState(false);

  // Position dialog — editingPos null = add mode; otherwise edit that position.
  const [posDialog, setPosDialog] = useState<{
    portfolioId: string;
    posId: string | null;
  } | null>(null);
  const [posForm, setPosForm] = useState({
    ticker: "",
    shares: "",
    avgCost: "",
    currentPrice: "",
    unrealizedPnl: "",
    currency: "USD",
  });
  const [savingPos, setSavingPos] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // Broker sync is owner-only (app-wide credentials) — hide the button for anyone else.
  const [canSync, setCanSync] = useState(false);
  const [syncResults, setSyncResults] = useState<
    { broker: string; ok: boolean; message: string; asOf?: string }[] | null
  >(null);

  const loadPortfolios = useCallback(async () => {
    try {
      const [pfRes, bdRes] = await Promise.all([
        fetch("/api/portfolio/live"),
        fetch("/api/portfolio/breakdown"),
      ]);
      const pfJson = await pfRes.json();
      const bdJson = await bdRes.json();
      if (pfJson.success) {
        // Handle both old and new response shapes
        const data = pfJson.data;
        if (Array.isArray(data)) {
          setPortfolios(data);
          setFxWarnings([]);
          setTotals(null);
        } else if (data.portfolios) {
          setPortfolios(data.portfolios);
          setFxWarnings(Array.isArray(data.warnings) ? data.warnings : []);
          setTotals(data.totals ?? null);
        }
      }
      if (bdJson.success) {
        setBreakdown(bdJson.data);
        setBreakdownNeedsKey(bdJson.needsKey === true);
      }
    } catch (e) {
      console.error("Portfolio load failed:", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios]);

  useEffect(() => {
    fetch("/api/portfolio/sync")
      .then((r) => r.json())
      .then((j) => setCanSync(j?.success === true && j.data?.canSync === true))
      .catch(() => setCanSync(false));
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadPortfolios();
    setRefreshing(false);
  };

  const handleBrokerSync = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/portfolio/sync", { method: "POST" });
      const json = await res.json();
      if (json.success) {
        setSyncResults(json.data.results);
        await loadPortfolios();
      } else {
        setSyncResults([
          { broker: "Sync", ok: false, message: json.error ?? "Sync failed" },
        ]);
      }
    } catch (e) {
      setSyncResults([
        { broker: "Sync", ok: false, message: e instanceof Error ? e.message : "Sync failed" },
      ]);
    }
    setSyncing(false);
  };

  const handleCurrencyChange = async (
    portfolioId: string,
    currency: string,
  ) => {
    try {
      const res = await fetch(`/api/portfolio/${portfolioId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseCurrency: currency }),
      });
      const json = await res.json();
      if (json.success) {
        loadPortfolios();
      }
    } catch (e) {
      console.error("Currency change failed:", e);
    }
  };

  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("broker", broker);
      if (name) formData.append("name", name);

      const res = await fetch("/api/portfolio/import", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (json.success) {
        setImportOpen(false);
        setFile(null);
        setName("");
        loadPortfolios();
      }
    } catch (e) {
      console.error("Portfolio import failed:", e);
    }
    setImporting(false);
  };

  const handleEnrich = async () => {
    setEnriching(true);
    try {
      const res = await fetch("/api/portfolio/enrich", { method: "POST" });
      const json = await res.json();
      if (json.success && json.data.enriched > 0) {
        loadPortfolios();
      }
    } catch (e) {
      console.error("Enrich failed:", e);
    }
    setEnriching(false);
  };

  // Accepts "1234.56", "1234,56" and German "1.234,56" (thousand-dot +
  // decimal-comma). A single .replace(",", ".") left "1.234,56" as NaN.
  const toNum = (v: string) => {
    const s = v.trim();
    return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  };
  // Optional numeric field → number | undefined (omit empty so the API keeps null).
  const num = (v: string) => (v.trim() === "" ? undefined : toNum(v));

  const handleCreatePortfolio = async () => {
    if (!pfForm.name.trim()) return;
    setSavingPf(true);
    setActionError(null);
    try {
      const res = await fetch("/api/portfolio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: pfForm.name.trim(),
          baseCurrency: pfForm.baseCurrency,
          accountValue: num(pfForm.accountValue) ?? null,
          cash: num(pfForm.cash) ?? null,
          marginUsed: num(pfForm.marginUsed) ?? null,
          healthPct: num(pfForm.healthPct) ?? null,
          netDeposits: num(pfForm.netDeposits) ?? null,
          interestPaid: num(pfForm.interestPaid) ?? null,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setNewPfOpen(false);
        setPfForm({
          name: "",
          baseCurrency,
          accountValue: "",
          cash: "",
          marginUsed: "",
          healthPct: "",
          netDeposits: "",
          interestPaid: "",
        });
        loadPortfolios();
      } else {
        setActionError(json.error || "Failed to create portfolio");
      }
    } catch {
      setActionError("Failed to create portfolio");
    }
    setSavingPf(false);
  };

  const handleDeletePortfolio = async (id: string, label: string) => {
    if (!confirm(`Delete portfolio "${label}" and all its positions?`)) return;
    try {
      const res = await fetch(`/api/portfolio/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) loadPortfolios();
    } catch (e) {
      console.error("Delete portfolio failed:", e);
    }
  };

  const openAddPosition = (portfolioId: string) => {
    setActionError(null);
    setPosForm({
      ticker: "",
      shares: "",
      avgCost: "",
      currentPrice: "",
      unrealizedPnl: "",
      currency: "USD",
    });
    setPosDialog({ portfolioId, posId: null });
  };

  const openEditPosition = (portfolioId: string, pos: EnrichedPosition) => {
    setActionError(null);
    setPosForm({
      ticker: pos.ticker,
      shares: String(pos.shares),
      avgCost: pos.avgCost ? String(pos.avgCost) : "",
      currentPrice: pos.currentPrice ? String(pos.currentPrice) : "",
      unrealizedPnl:
        pos.unrealizedPnl != null ? String(pos.unrealizedPnl) : "",
      currency: pos.positionCurrency || pos.currency || "USD",
    });
    setPosDialog({ portfolioId, posId: pos.id });
  };

  const handleSavePosition = async () => {
    if (!posDialog || !posForm.ticker.trim() || posForm.shares.trim() === "")
      return;
    setSavingPos(true);
    setActionError(null);
    const payload = {
      ticker: posForm.ticker.trim(),
      shares: toNum(posForm.shares),
      avgCost: num(posForm.avgCost),
      currentPrice: num(posForm.currentPrice),
      unrealizedPnl: num(posForm.unrealizedPnl),
      currency: posForm.currency,
    };
    const url = posDialog.posId
      ? `/api/portfolio/${posDialog.portfolioId}/positions/${posDialog.posId}`
      : `/api/portfolio/${posDialog.portfolioId}/positions`;
    try {
      const res = await fetch(url, {
        method: posDialog.posId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        setPosDialog(null);
        loadPortfolios();
      } else {
        setActionError(json.error || "Failed to save position");
      }
    } catch {
      setActionError("Failed to save position");
    }
    setSavingPos(false);
  };

  const handleDeletePosition = async (
    portfolioId: string,
    posId: string,
    ticker: string,
  ) => {
    if (!confirm(`Remove ${ticker} from this portfolio?`)) return;
    try {
      const res = await fetch(
        `/api/portfolio/${portfolioId}/positions/${posId}`,
        { method: "DELETE" },
      );
      const json = await res.json();
      if (json.success) loadPortfolios();
    } catch (e) {
      console.error("Delete position failed:", e);
    }
  };

  // Check if any position is missing sector data
  const hasUnenrichedPositions = portfolios.some((p) =>
    p.positions.some((pos) => !pos.sector),
  );

  // Cross-portfolio totals come from the server in the base currency: manual books count at
  // their account value (never position notional), every amount is converted
  // before it is added, and rows without an FX rate are left out + warned.
  const grandTotalMarketValue = totals?.value ?? 0;
  const grandTotalPL = totals?.unrealizedPL ?? 0;
  const grandTotalPLPercent = totals?.unrealizedPLPercent ?? 0;
  const grandDailyChange = totals?.dailyChange ?? 0;
  const grandRealized = totals?.realized ?? 0;
  const hasRealized = portfolios.some((p) => p.realizedGain != null);
  const displayCurrency = baseCurrency;

  const fmt = (n: number, ccy?: string) =>
    formatCurrencyCompact(n, ccy || displayCurrency);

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
            Portfolio
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Live positions with real-time P&L &amp; multi-currency support
          </Typography>
        </Box>
        <Box
          sx={{
            display: "flex",
            gap: 1,
            flexWrap: "wrap",
            "& .MuiButton-root": { whiteSpace: "nowrap" },
          }}
        >
          {hasUnenrichedPositions && (
            <Button
              variant="outlined"
              startIcon={
                enriching ? (
                  <CircularProgress
                    size={18}
                    sx={{ color: themeColors.gold }}
                  />
                ) : (
                  <AutoFixHigh />
                )
              }
              onClick={handleEnrich}
              disabled={enriching}
              sx={{
                borderColor: "rgba(255, 138, 102, 0.4)",
                color: themeColors.clayText,
                "&:hover": {
                  borderColor: themeColors.clayText,
                  backgroundColor: "rgba(255, 138, 102, 0.08)",
                },
              }}
            >
              {enriching ? "Enriching..." : "Enrich Sectors"}
            </Button>
          )}
          <Button
            variant="outlined"
            startIcon={
              refreshing ? (
                <CircularProgress size={18} sx={{ color: themeColors.gold }} />
              ) : (
                <Refresh />
              )
            }
            onClick={handleRefresh}
            disabled={refreshing}
          >
            Refresh
          </Button>
{canSync && (
          <Button
            variant="outlined"
            startIcon={
              syncing ? (
                <CircularProgress size={18} sx={{ color: themeColors.gold }} />
              ) : (
                <Sync />
              )
            }
            onClick={handleBrokerSync}
            disabled={syncing}
          >
            {syncing ? "Syncing..." : "Sync T212 + IBKR"}
          </Button>
          )}
          <Button
            variant="outlined"
            startIcon={<FileDownload />}
            href="/api/portfolio/export"
          download
          >
            Export CSV
          </Button>
          <Button
            variant="outlined"
            startIcon={<Add />}
            onClick={() => {
              setActionError(null);
              setNewPfOpen(true);
            }}
          >
            New Portfolio
          </Button>
          <Button
            variant="contained"
            startIcon={<Upload />}
            onClick={() => setImportOpen(true)}
          >
            Import CSV
          </Button>
        </Box>
      </Box>
      {syncResults && (
        <Alert
          severity={syncResults.every((r) => r.ok) ? "success" : "warning"}
          onClose={() => setSyncResults(null)}
          sx={{ mb: 3 }}
        >
          {syncResults.map((r) => (
            <div key={r.broker}>
              {r.message}
              {r.ok && r.asOf && r.broker === "IBKR"
                ? ` (end of day ${r.asOf.slice(0, 10)})`
                : ""}
            </div>
          ))}
        </Alert>
      )}
      {/* FX warnings — a missing rate means converted totals are inaccurate */}
      {fxWarnings.length > 0 && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          {fxWarnings.map((w) => (
            <Box key={w} component="span" sx={{ display: "block" }}>
              {w}
            </Box>
          ))}
        </Alert>
      )}
      {/* Summary Cards */}
      {portfolios.length > 0 && (
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid size={{ xs: 6, md: 2 }}>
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
                  {fmt(grandTotalMarketValue)}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ color: themeColors.textMuted }}
                >
                  {totals && totals.portfoliosExcluded > 0
                    ? `${totals.portfoliosCounted} of ${totals.portfoliosCounted + totals.portfoliosExcluded} accounts counted`
                    : "manual books at account value"}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid size={{ xs: 6, md: 2 }}>
            <Card>
              <CardContent>
                <Typography
                  variant="caption"
                  sx={{
                    color: themeColors.textMuted,
                  }}
                >
                  Unrealized P&L
                </Typography>
                <Typography
                  variant="h5"
                  sx={{
                    fontWeight: 600,
                    mt: 0.5,
                    color: plColor(grandTotalPL),
                  }}
                >
                  {grandTotalPL >= 0 ? "+" : ""}
                  {fmt(grandTotalPL)}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid size={{ xs: 6, md: 2 }}>
            <Card>
              <CardContent>
                <Typography
                  variant="caption"
                  sx={{
                    color: themeColors.textMuted,
                  }}
                >
                  Total P&L %
                </Typography>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 0.5,
                    mt: 0.5,
                  }}
                >
                  {grandTotalPLPercent >= 0 ? (
                    <TrendingUp sx={{ color: themeColors.success }} />
                  ) : (
                    <TrendingDown sx={{ color: themeColors.error }} />
                  )}
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      color: plColor(grandTotalPLPercent),
                    }}
                  >
                    {grandTotalPLPercent >= 0 ? "+" : ""}
                    {grandTotalPLPercent.toFixed(2)}%
                  </Typography>
                </Box>
              </CardContent>
            </Card>
          </Grid>
          <Grid size={{ xs: 6, md: 2 }}>
            <Card>
              <CardContent>
                <Typography
                  variant="caption"
                  sx={{
                    color: themeColors.textMuted,
                  }}
                >
                  Today&apos;s Change
                </Typography>
                <Typography
                  variant="h5"
                  sx={{
                    fontWeight: 600,
                    mt: 0.5,
                    color: plColor(grandDailyChange),
                  }}
                >
                  {grandDailyChange >= 0 ? "+" : ""}
                  {fmt(grandDailyChange)}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
          {hasRealized && (
            <Grid size={{ xs: 6, md: 2 }}>
              <Card>
                <CardContent>
                  <Typography
                    variant="caption"
                    sx={{
                      color: themeColors.textMuted,
                    }}
                  >
                    Realized P&L
                  </Typography>
                  <Typography
                    variant="h5"
                    sx={{
                      fontWeight: 600,
                      mt: 0.5,
                      color: plColor(grandRealized),
                    }}
                  >
                    {grandRealized >= 0 ? "+" : ""}
                    {formatCurrencyCompact(grandRealized, displayCurrency)}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted }}
                  >
                    banked (closed)
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          )}
        </Grid>
      )}
      {portfolios.length > 0 && <RulesChecklist reloadKey={portfolios.length} />}
      {portfolios.map((portfolio) => {
        const baseCcy = portfolio.baseCurrency || baseCurrency;
        const sym = getCurrencySymbol(baseCcy);
        const isManual = portfolio.broker === "manual";
        // Account-level chips use the broker account's own currency (which can
        // differ from how USD positions are displayed — e.g. EUR IBKR account).
        const acctCcy = portfolio.accountCurrency || baseCcy;
        // Pie slices only for rows that converted into the base currency —
        // a native-currency value would be drawn on the wrong scale.
        const pieData = portfolio.positions
          .filter((p) => p.convertedMarketValue != null)
          .map((p) => ({
            name: p.ticker,
            value: Math.abs(p.convertedMarketValue as number),
          }));

        return (
          <Card key={portfolio.id} sx={{ mb: 3 }}>
            <CardContent>
              <Box
                sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}
              >
                <AccountBalance sx={{ color: themeColors.gold }} />
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {portfolio.name}
                </Typography>
                <Chip label={portfolio.broker} size="small" />
                <Chip
                  label={`${portfolio.positions.length} positions`}
                  size="small"
                  variant="outlined"
                />
                {/* Currency Selector */}
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 0.5,
                    ml: 1,
                  }}
                >
                  <CurrencyExchange
                    sx={{ fontSize: 18, color: themeColors.textMuted }}
                  />
                  <FormControl size="small" sx={{ minWidth: 80 }}>
                    <Select
                      value={baseCcy}
                      onChange={(e) =>
                        handleCurrencyChange(portfolio.id, e.target.value)
                      }
                      sx={{
                        fontSize: "0.8rem",
                        height: 28,
                        color: themeColors.clayText,
                        "& .MuiOutlinedInput-notchedOutline": {
                          borderColor: "rgba(255, 138, 102, 0.3)",
                        },
                        "&:hover .MuiOutlinedInput-notchedOutline": {
                          borderColor: "rgba(255, 138, 102, 0.5)",
                        },
                      }}
                    >
                      {CURRENCIES.map((c) => (
                        <MenuItem key={c} value={c}>
                          {getCurrencySymbol(c)} {c}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Box>
                <Box sx={{ flex: 1 }} />
                <Typography
                  variant="body2"
                  sx={{
                    color: plColor(
                      portfolio.totalConvertedUnrealizedPL ??
                        portfolio.totalUnrealizedPL,
                    ),
                    fontWeight: 600,
                  }}
                >
                  {(portfolio.totalConvertedUnrealizedPL ??
                    portfolio.totalUnrealizedPL) >= 0
                    ? "+"
                    : ""}
                  {formatCurrencyCompact(
                    portfolio.totalConvertedUnrealizedPL ??
                      portfolio.totalUnrealizedPL,
                    baseCcy,
                  )}{" "}
                  (
                  {(
                    portfolio.totalConvertedUnrealizedPLPercent ??
                    portfolio.totalUnrealizedPLPercent
                  ).toFixed(2)}
                  %)
                </Typography>
                {portfolio.realizedGain != null && (
                  <Chip
                    size="small"
                    label={`Realized ${portfolio.realizedGain >= 0 ? "+" : ""}${formatCurrencyCompact(portfolio.realizedGain, acctCcy)}`}
                    sx={{
                      ml: 1,
                      fontWeight: 600,
                      backgroundColor:
                        portfolio.realizedGain >= 0
                          ? "rgba(143, 203, 180, 0.15)"
                          : "rgba(255, 138, 102, 0.15)",
                      color: plColor(portfolio.realizedGain),
                    }}
                  />
                )}
                {isManual && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddCircleOutlined />}
                    onClick={() => openAddPosition(portfolio.id)}
                    sx={{ ml: 1 }}
                  >
                    Add Position
                  </Button>
                )}
                <IconButton
                  size="small"
                  aria-label="Delete portfolio"
                  onClick={() =>
                    handleDeletePortfolio(portfolio.id, portfolio.name)
                  }
                  sx={{ color: themeColors.error, ml: 0.5 }}
                >
                  <Delete fontSize="small" />
                </IconButton>
              </Box>

              {/* Account-level summary for manual (broker mirror) books */}
              {isManual &&
                (portfolio.accountValue != null ||
                  portfolio.cash != null ||
                  portfolio.marginUsed != null ||
                  portfolio.healthPct != null) && (
                  <Box
                    sx={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 1,
                      mb: 2,
                    }}
                  >
                    {portfolio.accountValue != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Net liq ${formatCurrencyCompact(
                          portfolio.accountValue,
                          acctCcy,
                        )}`}
                      />
                    )}
                    {portfolio.cash != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Cash ${formatCurrencyCompact(
                          portfolio.cash,
                          acctCcy,
                        )}`}
                      />
                    )}
                    {portfolio.marginUsed != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Margin ${formatCurrencyCompact(
                          portfolio.marginUsed,
                          acctCcy,
                        )}`}
                      />
                    )}
                    {portfolio.healthPct != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Health ${portfolio.healthPct.toFixed(0)}%`}
                      />
                    )}
                    {portfolio.netDeposits != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Deposited ${formatCurrencyCompact(
                          portfolio.netDeposits,
                          acctCcy,
                        )}`}
                      />
                    )}
                    {portfolio.interestPaid != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Interest paid ${formatCurrencyCompact(
                          portfolio.interestPaid,
                          acctCcy,
                        )}`}
                        sx={{ color: themeColors.error }}
                      />
                    )}
                    {portfolio.trueReturn != null && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`True return ${
                          portfolio.trueReturn >= 0 ? "+" : ""
                        }${formatCurrencyCompact(
                          portfolio.trueReturn,
                          acctCcy,
                        )}`}
                        sx={{
                          fontWeight: 600,
                          color: plColor(portfolio.trueReturn),
                          borderColor: plColor(portfolio.trueReturn),
                        }}
                      />
                    )}
                  </Box>
                )}

              <Grid container spacing={3}>
                {/* Positions Table */}
                <Grid size={{ xs: 12, md: 8 }}>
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
                            Avg Cost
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
                            {isManual ? "Exposure" : "Mkt Value"} ({sym})
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            P&L ({sym})
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            P&L (%)
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            Daily
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            {isManual ? "Edit" : ""}
                          </TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {portfolio.positions.map((pos) => {
                          // Converted rows show in the base currency; a row
                          // with no FX rate shows natively in its own currency.
                          const rowCcy =
                            pos.convertedMarketValue != null
                              ? baseCcy
                              : pos.positionCurrency;
                          const mktVal =
                            pos.convertedMarketValue ?? pos.marketValue;
                          const pl =
                            pos.convertedUnrealizedPL ?? pos.unrealizedPL;
                          return (
                            <TableRow
                              key={pos.id}
                              hover
                              sx={{ cursor: "pointer" }}
                              onClick={() =>
                                isManual
                                  ? openEditPosition(portfolio.id, pos)
                                  : router.push(`/stock/${pos.ticker}`)
                              }
                            >
                              <TableCell>
                                <Box
                                  sx={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 0.5,
                                  }}
                                >
                                  <Typography
                                    sx={{
                                      fontWeight: 600,
                                      color: themeColors.clayText,
                                    }}
                                  >
                                    {pos.ticker}
                                  </Typography>
                                  <EarningsBadge earning={earningsMap.get(pos.ticker)} />
                                  {pos.positionCurrency &&
                                    pos.positionCurrency !== baseCcy && (
                                      <Chip
                                        label={pos.positionCurrency}
                                        size="small"
                                        sx={{
                                          height: 20,
                                          fontSize: "0.75rem",
                                          backgroundColor:
                                            "rgba(108, 201, 218, 0.15)",
                                          color: "#6cc9da",
                                        }}
                                      />
                                    )}
                                </Box>
                              </TableCell>
                              <TableCell align="right">
                                {pos.shares.toFixed(2)}
                              </TableCell>
                              <TableCell align="right">
                                {unitPrice(pos.avgCost, pos.currency)}
                              </TableCell>
                              <TableCell align="right">
                                {pos.unpriced ? "no price" : unitPrice(pos.currentPrice, pos.positionCurrency)}
                              </TableCell>
                              <TableCell align="right">
                                {pos.unpriced ? "—" : formatCurrencyCompact(mktVal, rowCcy)}
                                {pos.fxMissing && (
                                  <Typography
                                    component="span"
                                    variant="caption"
                                    sx={{ color: themeColors.warning, display: "block" }}
                                  >
                                    no FX rate — not in totals
                                  </Typography>
                                )}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{
                                  color: plColor(pl),
                                  fontWeight: 600,
                                }}
                              >
                                {pos.unpriced ? "—" : `${pl >= 0 ? "+" : ""}${formatCurrencyCompact(pl, rowCcy)}`}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{
                                  color: plColor(pos.unrealizedPLPercent),
                                }}
                              >
                                {pos.unpriced ? "—" : `${pos.unrealizedPLPercent >= 0 ? "+" : ""}${pos.unrealizedPLPercent.toFixed(1)}%`}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{
                                  color: plColor(pos.dailyChangePercent),
                                }}
                              >
                                {isManual || pos.unpriced
                                  ? "—"
                                  : `${pos.dailyChangePercent >= 0 ? "+" : ""}${pos.dailyChangePercent.toFixed(2)}%`}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{ whiteSpace: "nowrap" }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {isManual && (
                                  <>
                                    <IconButton
                                      size="small"
                                      aria-label="Edit position"
                                      onClick={() =>
                                        openEditPosition(portfolio.id, pos)
                                      }
                                      sx={{ color: themeColors.textMuted }}
                                    >
                                      <Edit fontSize="small" />
                                    </IconButton>
                                    <IconButton
                                      size="small"
                                      aria-label="Delete position"
                                      onClick={() =>
                                        handleDeletePosition(
                                          portfolio.id,
                                          pos.id,
                                          pos.ticker,
                                        )
                                      }
                                      sx={{ color: themeColors.error }}
                                    >
                                      <Delete fontSize="small" />
                                    </IconButton>
                                  </>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Grid>

                {/* Pie Chart */}
                <Grid size={{ xs: 12, md: 4 }}>
                  <Box
                    sx={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                    }}
                  >
                    <PieIcon sx={{ color: themeColors.textMuted, mb: 1 }} />
                    <Typography
                      variant="caption"
                      sx={{ color: themeColors.textMuted, mb: 1 }}
                    >
                      {isManual
                        ? "Exposure by position (notional, not value)"
                        : "Allocation (Market Value)"}
                    </Typography>
                    <ResponsiveContainer width="100%" height={200}>
                      <PieChart>
                        <Pie
                          data={pieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={80}
                          strokeWidth={0}
                        >
                          {pieData.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number) =>
                            formatCurrencyCompact(value, baseCcy)
                          }
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    {isManual ? (
                      <>
                        <Typography variant="h6" sx={{ fontWeight: 600, mt: 1 }}>
                          Account value:{" "}
                          {portfolio.accountValue != null
                            ? formatCurrencyCompact(portfolio.accountValue, acctCcy)
                            : "not recorded"}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{ color: themeColors.textMuted }}
                        >
                          Exposure{" "}
                          {formatCurrencyCompact(
                            portfolio.totalConvertedMarketValue,
                            baseCcy,
                          )}{" "}
                          — CFD rows are notional
                        </Typography>
                      </>
                    ) : (
                      <Typography variant="h6" sx={{ fontWeight: 600, mt: 1 }}>
                        Total:{" "}
                        {formatCurrencyCompact(
                          portfolio.totalConvertedMarketValue,
                          baseCcy,
                        )}
                      </Typography>
                    )}
                    {(portfolio.exclusions ?? []).map((x) => (
                      <Typography
                        key={x}
                        variant="caption"
                        sx={{ color: themeColors.warning, display: "block", textAlign: "center" }}
                      >
                        {x}
                      </Typography>
                    ))}
                  </Box>
                </Grid>
              </Grid>
            </CardContent>
          </Card>
        );
      })}
      {/* Sector & Country Breakdown */}
      {breakdownNeedsKey && breakdown && breakdown.sectors.length === 0 && breakdown.countries.length === 0 && (
        <FmpKeyNote what="The sector and country breakdown" />
      )}
      {breakdown &&
        (breakdown.sectors.length > 0 || breakdown.countries.length > 0) && (
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography
                variant="h6"
                sx={{ fontWeight: 600, mb: 2, color: themeColors.clayText }}
              >
                Portfolio Breakdown
              </Typography>
              <Grid container spacing={3}>
                {/* Sector Pie */}
                {breakdown.sectors.length > 0 && (
                  <Grid size={{ xs: 12, md: 6 }}>
                    <Typography
                      variant="subtitle2"
                      sx={{
                        color: themeColors.textSecondary,
                        textAlign: "center",
                        mb: 1,
                      }}
                    >
                      By Sector
                    </Typography>
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Pie
                          data={breakdown.sectors.map((s) => ({
                            name: s.name,
                            value: s.marketValue,
                          }))}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={85}
                          strokeWidth={0}
                        >
                          {breakdown.sectors.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number) =>
                            fmt(value, displayCurrency)
                          }
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </Grid>
                )}
                {/* Country Pie */}
                {breakdown.countries.length > 0 && (
                  <Grid size={{ xs: 12, md: 6 }}>
                    <Typography
                      variant="subtitle2"
                      sx={{
                        color: themeColors.textSecondary,
                        textAlign: "center",
                        mb: 1,
                      }}
                    >
                      By Country
                    </Typography>
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Pie
                          data={breakdown.countries.map((c) => ({
                            name: c.name,
                            value: c.marketValue,
                          }))}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={85}
                          strokeWidth={0}
                        >
                          {breakdown.countries.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number) =>
                            fmt(value, displayCurrency)
                          }
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </Grid>
                )}
                {/* Breakdown Table */}
                <Grid size={12}>
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell sx={{ color: themeColors.textMuted }}>
                            Sector
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            # Holdings
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            Market Value
                          </TableCell>
                          <TableCell
                            sx={{ color: themeColors.textMuted }}
                            align="right"
                          >
                            % Allocation
                          </TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {breakdown.sectors.map((s, i) => (
                          <TableRow key={s.name}>
                            <TableCell>
                              <Box
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 1,
                                }}
                              >
                                <Box
                                  sx={{
                                    width: 12,
                                    height: 12,
                                    borderRadius: "50%",
                                    backgroundColor: COLORS[i % COLORS.length],
                                  }}
                                />
                                <Typography
                                  variant="body2"
                                  sx={{ fontWeight: 500 }}
                                >
                                  {s.name}
                                </Typography>
                              </Box>
                            </TableCell>
                            <TableCell align="right">{s.holdings}</TableCell>
                            <TableCell align="right">
                              {fmt(s.marketValue, displayCurrency)}
                            </TableCell>
                            <TableCell align="right">
                              {s.percentage.toFixed(1)}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Grid>
              </Grid>
            </CardContent>
          </Card>
        )}
      {portfolios.length === 0 && (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <AccountBalance
            sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
          />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            No portfolios imported yet
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: themeColors.textMuted, mb: 2 }}
          >
            Import a CSV (Trading212 / IBKR) or add a manual portfolio by hand
          </Typography>
          <Box sx={{ display: "flex", gap: 1, justifyContent: "center" }}>
            <Button
              variant="outlined"
              onClick={() => {
                setActionError(null);
                setNewPfOpen(true);
              }}
              startIcon={<Add />}
            >
              New Portfolio
            </Button>
            <Button
              variant="contained"
              onClick={() => setImportOpen(true)}
              startIcon={<Upload />}
            >
              Import CSV
            </Button>
          </Box>
        </Box>
      )}
      {/* Import Dialog */}
      <Dialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        maxWidth="sm"
        fullWidth
        slotProps={{
          paper: {
            sx: {
              backgroundColor: "#143650",
            },
          }
        }}
      >
        <DialogTitle>Import Portfolio</DialogTitle>
        <DialogContent
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            pt: "8px !important",
          }}
        >
          <FormControl fullWidth>
            <InputLabel>Broker</InputLabel>
            <Select
              value={broker}
              onChange={(e) => setBroker(e.target.value)}
              label="Broker"
            >
              <MenuItem value="trading212">Trading212</MenuItem>
              <MenuItem value="ibkr">IBKR</MenuItem>
            </Select>
          </FormControl>
          <TextField
            fullWidth
            label="Portfolio Name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Main Portfolio"
          />
          <Button variant="outlined" component="label">
            {file ? file.name : "Select CSV File"}
            <input
              type="file"
              hidden
              accept=".csv"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Button>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setImportOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleImport}
            disabled={!file || importing}
          >
            {importing ? <CircularProgress size={20} /> : "Import"}
          </Button>
        </DialogActions>
      </Dialog>
      {/* New Manual Portfolio Dialog */}
      <Dialog
        open={newPfOpen}
        onClose={() => setNewPfOpen(false)}
        maxWidth="sm"
        fullWidth
        slotProps={{
          paper: { sx: { backgroundColor: "#143650" } }
        }}
      >
        <DialogTitle>New Portfolio (manual)</DialogTitle>
        <DialogContent
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            pt: "8px !important",
          }}
        >
          <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
            A manual portfolio mirrors a broker screen (e.g. your T212 CFD or
            IBKR account). The numbers you type are kept as-is — the app won&apos;t
            re-price them.
          </Typography>
          <TextField
            fullWidth
            label="Name"
            value={pfForm.name}
            onChange={(e) => setPfForm({ ...pfForm, name: e.target.value })}
            placeholder="e.g. My second account"
            autoFocus
          />
          <FormControl fullWidth>
            <InputLabel>Base currency</InputLabel>
            <Select
              value={pfForm.baseCurrency}
              label="Base currency"
              onChange={(e) =>
                setPfForm({ ...pfForm, baseCurrency: e.target.value })
              }
            >
              {CURRENCIES.map((c) => (
                <MenuItem key={c} value={c}>
                  {getCurrencySymbol(c)} {c}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              fullWidth
              label="Account value (optional)"
              value={pfForm.accountValue}
              onChange={(e) =>
                setPfForm({ ...pfForm, accountValue: e.target.value })
              }
              placeholder="10000.00"
            />
            <TextField
              fullWidth
              label="Cash (optional)"
              value={pfForm.cash}
              onChange={(e) => setPfForm({ ...pfForm, cash: e.target.value })}
              placeholder="1000.00"
            />
          </Box>
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              fullWidth
              label="Margin used (optional)"
              value={pfForm.marginUsed}
              onChange={(e) =>
                setPfForm({ ...pfForm, marginUsed: e.target.value })
              }
              placeholder="9000.00"
            />
            <TextField
              fullWidth
              label="Health % (optional)"
              value={pfForm.healthPct}
              onChange={(e) =>
                setPfForm({ ...pfForm, healthPct: e.target.value })
              }
              placeholder="53"
            />
          </Box>
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              fullWidth
              label="Deposited / net contributions (optional)"
              value={pfForm.netDeposits}
              onChange={(e) =>
                setPfForm({ ...pfForm, netDeposits: e.target.value })
              }
              placeholder="8500.00"
            />
            <TextField
              fullWidth
              label="Interest/financing paid (optional, negative)"
              value={pfForm.interestPaid}
              onChange={(e) =>
                setPfForm({ ...pfForm, interestPaid: e.target.value })
              }
              placeholder="-250.00"
            />
          </Box>
          {actionError && <Alert severity="error">{actionError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewPfOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleCreatePortfolio}
            disabled={!pfForm.name.trim() || savingPf}
          >
            {savingPf ? <CircularProgress size={20} /> : "Create"}
          </Button>
        </DialogActions>
      </Dialog>
      {/* Add / Edit Position Dialog */}
      <Dialog
        open={posDialog !== null}
        onClose={() => setPosDialog(null)}
        maxWidth="sm"
        fullWidth
        slotProps={{
          paper: { sx: { backgroundColor: "#143650" } }
        }}
      >
        <DialogTitle>
          {posDialog?.posId ? "Edit Position" : "Add Position"}
        </DialogTitle>
        <DialogContent
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            pt: "8px !important",
          }}
        >
          <TextField
            fullWidth
            label="Instrument / ticker"
            value={posForm.ticker}
            onChange={(e) => setPosForm({ ...posForm, ticker: e.target.value })}
            placeholder="AMD  or  USA Tech 100"
            autoFocus
          />
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              fullWidth
              label="Quantity"
              value={posForm.shares}
              onChange={(e) =>
                setPosForm({ ...posForm, shares: e.target.value })
              }
              placeholder="10.5"
            />
            <FormControl sx={{ minWidth: 110 }}>
              <InputLabel>Currency</InputLabel>
              <Select
                value={posForm.currency}
                label="Currency"
                onChange={(e) =>
                  setPosForm({ ...posForm, currency: e.target.value })
                }
              >
                {CURRENCIES.map((c) => (
                  <MenuItem key={c} value={c}>
                    {getCurrencySymbol(c)} {c}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              fullWidth
              label="Current price"
              value={posForm.currentPrice}
              onChange={(e) =>
                setPosForm({ ...posForm, currentPrice: e.target.value })
              }
              placeholder="150.00"
            />
            <TextField
              fullWidth
              label="Avg cost (optional)"
              value={posForm.avgCost}
              onChange={(e) =>
                setPosForm({ ...posForm, avgCost: e.target.value })
              }
              placeholder="entry price"
            />
          </Box>
          <TextField
            fullWidth
            label={`P&L in ${posDialog ? (portfolios.find((p) => p.id === posDialog.portfolioId)?.baseCurrency ?? baseCurrency) : baseCurrency} (optional)`}
            value={posForm.unrealizedPnl}
            onChange={(e) =>
              setPosForm({ ...posForm, unrealizedPnl: e.target.value })
            }
            placeholder="250.00"
            helperText="The open P&L exactly as your broker shows it (account currency)."
          />
          {actionError && <Alert severity="error">{actionError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPosDialog(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSavePosition}
            disabled={
              !posForm.ticker.trim() ||
              posForm.shares.trim() === "" ||
              savingPos
            }
          >
            {savingPos ? (
              <CircularProgress size={20} />
            ) : posDialog?.posId ? (
              "Save"
            ) : (
              "Add"
            )}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
