"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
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
  ToggleButton,
  ToggleButtonGroup,
  TextField,
  Tooltip,
  LinearProgress,
  FormControlLabel,
  Switch,
  Dialog,
  DialogTitle,
  DialogContent,
  Alert as MuiAlert,
} from "@mui/material";
import {
  LocalFireDepartment,
  Refresh,
  Psychology,
  TrendingUp,
  TrendingDown,
  Remove,
  Bolt,
  FiberManualRecord,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

type AssetClass = "stock" | "crypto" | "all";
type Screen =
  | "top_gainers"
  | "top_losers"
  | "unusual_volume"
  | "most_active"
  | "gap_up"
  | "near_high";

interface ScannerHit {
  symbol: string;
  rawSymbol: string;
  assetClass: "stock" | "crypto";
  name: string;
  price: number;
  changePercent: number;
  volume: number;
  dollarVolume: number;
  high: number;
  low: number;
  rvol: number | null;
  rank: number;
  alphaScore: number;
  rangePosition: number;
  tags: string[];
}

interface ScanOutput {
  assetClass: string;
  screen: Screen;
  generatedAt: string | null;
  universeSize: number;
  count: number;
  hits: ScannerHit[];
}

interface AIScore {
  symbol: string;
  score: number;
  stance: "BULLISH" | "BEARISH" | "NEUTRAL";
  bull: string;
  bear: string;
  verdict: string;
  error?: boolean;
}

const ASSET_CLASSES: { value: AssetClass; label: string }[] = [
  { value: "stock", label: "Stocks" },
  { value: "crypto", label: "Crypto" },
  { value: "all", label: "All" },
];

const SCREENS: { value: Screen; label: string }[] = [
  { value: "top_gainers", label: "Gainers" },
  { value: "top_losers", label: "Losers" },
  { value: "unusual_volume", label: "Unusual Vol" },
  { value: "most_active", label: "Most Active" },
  { value: "gap_up", label: "Gap Up" },
  { value: "near_high", label: "52w High" },
];

// Stock-only screens (gap/52w need session open + 52-week data Yahoo only has
// for equities). Auto-disabled when viewing crypto.
const STOCK_ONLY_SCREENS: Screen[] = ["gap_up", "near_high"];

// Crypto is real-time and tolerant of frequent polls → live 5s refresh.
// Stocks are Yahoo free-tier (throttles) → a safe 60s.
const REFRESH_FAST_MS = 5_000;
const REFRESH_SLOW_MS = 60_000;

function fmtPrice(p: number): string {
  if (p >= 1000) return p.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (p >= 1) return p.toFixed(2);
  return p.toPrecision(4);
}

function fmtDollarVol(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(0)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

function changeColor(c: number): string {
  if (c > 0) return themeColors.success;
  if (c < 0) return themeColors.error;
  return themeColors.textSecondary;
}

export default function ScannerPage() {
  const router = useRouter();
  const [assetClass, setAssetClass] = useState<AssetClass>("stock");
  const [screen, setScreen] = useState<Screen>("top_gainers");
  const [minPrice, setMinPrice] = useState("");
  const [minAbsChange, setMinAbsChange] = useState("");
  const [minRvol, setMinRvol] = useState("");
  const [result, setResult] = useState<ScanOutput | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [aiStatus, setAiStatus] = useState<{
    provider: string;
    enabled: boolean;
    ollama: boolean;
  } | null>(null);

  // AI scoring dialog state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiScore, setAiScore] = useState<AIScore | null>(null);
  const [aiSymbol, setAiSymbol] = useState("");

  const scanRef = useRef<() => void>(() => {});

  const loadLast = useCallback(async () => {
    try {
      const res = await fetch("/api/scanner");
      const json = await res.json();
      if (json.success && json.data.generatedAt) {
        setResult(json.data);
        if (json.data.assetClass) setAssetClass(json.data.assetClass);
        if (json.data.screen) setScreen(json.data.screen);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadLast();
    // AI status badge — off, or the Ollama server's reachability.
    const offline = { provider: "off", enabled: false, ollama: false };
    fetch("/api/ai/status")
      .then((r) => r.json())
      .then((j) =>
        setAiStatus(
          j?.success
            ? {
                provider: String(j.data?.provider ?? "off"),
                enabled: Boolean(j.data?.enabled),
                ollama: Boolean(j.data?.ollama),
              }
            : offline,
        ),
      )
      .catch(() => setAiStatus(offline));
  }, [loadLast]);

  // Crypto has no gap/52w screens — fall back to gainers if one was selected.
  useEffect(() => {
    if (assetClass !== "stock" && STOCK_ONLY_SCREENS.includes(screen)) {
      setScreen("top_gainers");
    }
  }, [assetClass, screen]);

  // Run a scan for an explicit asset-class + screen. Taking them as args (rather
  // than reading state) lets the toggles scan immediately with their new value,
  // before React has committed the setState.
  const runScanWith = useCallback(
    async (ac: AssetClass, scr: Screen) => {
      setScanning(true);
      setError(null);
      try {
        const filters: Record<string, number> = {};
        if (minPrice.trim()) filters.minPrice = Number(minPrice);
        if (minAbsChange.trim()) filters.minAbsChangePct = Number(minAbsChange);
        if (minRvol.trim()) filters.minRvol = Number(minRvol);

        const res = await fetch("/api/scanner", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assetClass: ac,
            screen: scr,
            filters: Object.keys(filters).length ? filters : undefined,
            limit: 50,
          }),
        });
        const json = await res.json();
        if (json.success) setResult(json.data);
        else setError(json.error || "Scan failed");
      } catch {
        setError("Could not reach the server");
      }
      setScanning(false);
    },
    [minPrice, minAbsChange, minRvol],
  );

  const handleScan = useCallback(
    () => runScanWith(assetClass, screen),
    [runScanWith, assetClass, screen],
  );

  // Changing the asset class or screen should re-scan immediately — a toggle
  // that only highlights but leaves stale rows reads as "broken".
  const changeAssetClass = (v: AssetClass) => {
    const nextScreen =
      v !== "stock" && STOCK_ONLY_SCREENS.includes(screen) ? "top_gainers" : screen;
    setAssetClass(v);
    if (nextScreen !== screen) setScreen(nextScreen);
    runScanWith(v, nextScreen);
  };
  const changeScreen = (v: Screen) => {
    setScreen(v);
    runScanWith(assetClass, v);
  };

  // Keep a ref so the interval always calls the latest handleScan.
  useEffect(() => {
    scanRef.current = handleScan;
  }, [handleScan]);

  useEffect(() => {
    if (!autoRefresh) return;
    // Live 5s for crypto-only views; 60s when stocks are involved (Yahoo).
    const intervalMs =
      assetClass === "crypto" ? REFRESH_FAST_MS : REFRESH_SLOW_MS;
    const id = setInterval(() => scanRef.current(), intervalMs);
    return () => clearInterval(id);
  }, [autoRefresh, assetClass]);

  const validateInSignals = (hit: ScannerHit) => {
    // Signals engine is stock daily-bar based; only meaningful for equities.
    router.push(`/signals?symbol=${encodeURIComponent(hit.symbol)}`);
  };

  const openAiScore = async (hit: ScannerHit) => {
    setAiOpen(true);
    setAiLoading(true);
    setAiScore(null);
    setAiSymbol(hit.symbol);
    try {
      const res = await fetch("/api/ai/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: hit.symbol,
          assetClass: hit.assetClass,
          name: hit.name,
          price: hit.price,
          changePercent: hit.changePercent,
          rvol: hit.rvol,
        }),
      });
      const json = await res.json();
      if (json.success) setAiScore(json.data);
      else setAiScore({
        symbol: hit.symbol,
        score: 50,
        stance: "NEUTRAL",
        bull: "",
        bear: "",
        verdict: json.error || "Scoring failed",
        error: true,
      });
    } catch {
      setAiScore({
        symbol: hit.symbol,
        score: 50,
        stance: "NEUTRAL",
        bull: "",
        bear: "",
        verdict: "Could not reach the server",
        error: true,
      });
    }
    setAiLoading(false);
  };

  const stanceIcon = (s: AIScore["stance"]) =>
    s === "BULLISH" ? (
      <TrendingUp sx={{ color: themeColors.success }} />
    ) : s === "BEARISH" ? (
      <TrendingDown sx={{ color: themeColors.error }} />
    ) : (
      <Remove sx={{ color: themeColors.textSecondary }} />
    );

  return (
    <>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          mb: 3,
          flexWrap: "wrap",
          gap: 2,
        }}
      >
        <Box>
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

              display: "flex",
              alignItems: "center",
              gap: 1,
            }}
          >
            <LocalFireDepartment sx={{ color: themeColors.gold }} /> Momentum
            Scanner
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Full-market movers across stocks & crypto — ranked by relative
            momentum. Research only.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          {aiStatus !== null &&
            [
              {
                key: "ai",
                label: "AI",
                up: aiStatus.enabled && aiStatus.ollama,
                text: !aiStatus.enabled ? "off" : aiStatus.ollama ? "ready" : "offline",
                tip: !aiStatus.enabled
                  ? "AI is switched off (LLM_PROVIDER=off). See the README to turn it on."
                  : aiStatus.ollama
                    ? "Ollama online — AI features ready"
                    : "Ollama offline — AI features unavailable",
              },
            ].map((b) => (
              <Tooltip key={b.key} title={b.tip}>
                <Chip
                  size="small"
                  icon={
                    <FiberManualRecord
                      sx={{
                        fontSize: "12px !important",
                        color: `${b.up ? themeColors.success : themeColors.error} !important`,
                      }}
                    />
                  }
                  label={`${b.label} ${b.text}`}
                  sx={{
                    backgroundColor: b.up
                      ? "rgba(110, 224, 196,0.10)"
                      : "rgba(255, 133, 147,0.10)",
                    color: themeColors.textSecondary,
                  }}
                />
              </Tooltip>
            ))}
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
            }
            label={
              <Typography variant="caption" sx={{ color: themeColors.textSecondary }}>
                {assetClass === "crypto" ? "Live 5s" : "Auto 60s"}
              </Typography>
            }
          />
          <Button
            variant="contained"
            onClick={handleScan}
            disabled={scanning}
            startIcon={scanning ? <CircularProgress size={16} /> : <Refresh />}
          >
            {scanning ? "Scanning…" : "Scan"}
          </Button>
        </Box>
      </Box>
      {/* Controls */}
      <Box sx={{ display: "flex", gap: 2, mb: 2, flexWrap: "wrap", alignItems: "center" }}>
        <ToggleButtonGroup
          value={assetClass}
          exclusive
          size="small"
          onChange={(_, v) => v && changeAssetClass(v)}
          sx={{
            "& .MuiToggleButton-root": {
              color: themeColors.textSecondary,
              borderColor: themeColors.line,
              textTransform: "none",
            },
            "& .Mui-selected": {
              color: `${themeColors.gold} !important`,
              backgroundColor: "rgba(255, 138, 102,0.12) !important",
            },
          }}
        >
          {ASSET_CLASSES.map((a) => (
            <ToggleButton key={a.value} value={a.value}>
              {a.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>

        <ToggleButtonGroup
          value={screen}
          exclusive
          size="small"
          onChange={(_, v) => v && changeScreen(v)}
          sx={{
            "& .MuiToggleButton-root": {
              color: themeColors.textSecondary,
              borderColor: themeColors.line,
              textTransform: "none",
            },
            "& .Mui-selected": {
              color: `${themeColors.gold} !important`,
              backgroundColor: "rgba(255, 138, 102,0.12) !important",
            },
          }}
        >
          {SCREENS.map((s) => (
            <ToggleButton key={s.value} value={s.value}>
              {s.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>
      {/* Filters */}
      <Box sx={{ display: "flex", gap: 2, mb: 3, flexWrap: "wrap" }}>
        <TextField
          size="small"
          label="Min price"
          value={minPrice}
          onChange={(e) => setMinPrice(e.target.value.replace(/[^0-9.]/g, ""))}
          sx={{ width: 120 }}
        />
        <TextField
          size="small"
          label="Min |change| %"
          value={minAbsChange}
          onChange={(e) => setMinAbsChange(e.target.value.replace(/[^0-9.]/g, ""))}
          sx={{ width: 140 }}
        />
        <Tooltip title="Relative volume — stocks only (crypto has no rolling average)">
          <TextField
            size="small"
            label="Min RVOL"
            value={minRvol}
            onChange={(e) => setMinRvol(e.target.value.replace(/[^0-9.]/g, ""))}
            sx={{ width: 120 }}
          />
        </Tooltip>
      </Box>
      {error && (
        <MuiAlert severity="warning" sx={{ mb: 3 }} onClose={() => setError(null)}>
          {error}
        </MuiAlert>
      )}
      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      ) : result && result.hits.length > 0 ? (
        <Card>
          <CardContent>
            {result.generatedAt && (
              <Typography
                variant="caption"
                sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}
              >
                {new Date(result.generatedAt).toLocaleString()} · {result.count} hits
                from {result.universeSize} scanned
              </Typography>
            )}
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>#</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>Symbol</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      Price
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      Change
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      RVOL
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      $ Vol
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="right">
                      Alpha
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>Why</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }} align="center">
                      AI
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {result.hits.map((h) => (
                    <TableRow key={`${h.assetClass}:${h.symbol}`} hover>
                      <TableCell sx={{ color: themeColors.textMuted }}>{h.rank}</TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                          <Typography sx={{ fontWeight: 600, color: themeColors.gold }}>
                            {h.symbol}
                          </Typography>
                          <Chip
                            label={h.assetClass === "crypto" ? "C" : "S"}
                            size="small"
                            sx={{
                              height: 16,
                              fontSize: 12,
                              backgroundColor:
                                h.assetClass === "crypto"
                                  ? "rgba(143, 203, 180, 0.18)"
                                  : "rgba(108, 201, 218,0.18)",
                              color:
                                h.assetClass === "crypto"
                                  ? themeColors.sage
                                  : themeColors.accentCyan,
                            }}
                          />
                        </Box>
                        <Typography
                          variant="caption"
                          sx={{
                            color: themeColors.textMuted,
                            display: "block",
                            maxWidth: 150,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {h.name}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">${fmtPrice(h.price)}</TableCell>
                      <TableCell align="right">
                        <Typography sx={{ fontWeight: 600, color: changeColor(h.changePercent) }}>
                          {h.changePercent > 0 ? "+" : ""}
                          {h.changePercent.toFixed(2)}%
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        {h.rvol !== null ? `${h.rvol.toFixed(1)}×` : "—"}
                      </TableCell>
                      <TableCell align="right">{fmtDollarVol(h.dollarVolume)}</TableCell>
                      <TableCell align="right" sx={{ minWidth: 90 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                          <LinearProgress
                            variant="determinate"
                            value={h.alphaScore}
                            sx={{
                              flex: 1,
                              height: 6,
                              borderRadius: 3,
                              backgroundColor: "rgba(180, 214, 240, 0.06)",
                              "& .MuiLinearProgress-bar": { backgroundColor: themeColors.gold },
                            }}
                          />
                          <Typography variant="caption" sx={{ color: themeColors.textSecondary }}>
                            {h.alphaScore.toFixed(0)}
                          </Typography>
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", maxWidth: 220 }}>
                          {h.tags.slice(0, 2).map((t, i) => (
                            <Chip
                              key={i}
                              label={t}
                              size="small"
                              sx={{
                                height: 18,
                                fontSize: 12,
                                backgroundColor: "rgba(180, 214, 240, 0.06)",
                                color: themeColors.textSecondary,
                              }}
                            />
                          ))}
                        </Box>
                      </TableCell>
                      <TableCell align="center">
                        <Box sx={{ display: "flex", justifyContent: "center" }}>
                          {h.assetClass === "stock" && (
                            <Tooltip title="Validate this mover in the Signals engine">
                              <Button
                                size="small"
                                onClick={() => validateInSignals(h)}
                                sx={{ minWidth: 0, color: themeColors.sea }}
                              >
                                <Bolt fontSize="small" />
                              </Button>
                            </Tooltip>
                          )}
                          <Tooltip title="Bull/Bear AI debate score">
                            <Button
                              size="small"
                              onClick={() => openAiScore(h)}
                              sx={{ minWidth: 0, color: themeColors.sage }}
                            >
                              <Psychology fontSize="small" />
                            </Button>
                          </Tooltip>
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      ) : (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <LocalFireDepartment sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }} />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            No hits yet
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textMuted, mb: 2 }}>
            Pick an asset class and screen, then run a scan.
          </Typography>
          <Button
            variant="contained"
            onClick={handleScan}
            disabled={scanning}
            startIcon={scanning ? <CircularProgress size={16} /> : <LocalFireDepartment />}
          >
            Scan now
          </Button>
        </Box>
      )}
      {/* AI debate dialog */}
      <Dialog open={aiOpen} onClose={() => setAiOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Psychology sx={{ color: themeColors.sage }} />
          AI Debate — {aiSymbol}
        </DialogTitle>
        <DialogContent dividers>
          {aiLoading ? (
            <Box sx={{ textAlign: "center", py: 4 }}>
              <CircularProgress sx={{ color: themeColors.sage }} />
              <Typography variant="body2" sx={{ color: themeColors.textSecondary, mt: 2 }}>
                Bull vs bear, with live web research… (can take ~30–90s)
              </Typography>
            </Box>
          ) : aiScore ? (
            aiScore.error ? (
              <MuiAlert severity="warning">{aiScore.verdict}</MuiAlert>
            ) : (
              <Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2 }}>
                  {stanceIcon(aiScore.stance)}
                  <Typography variant="h5" sx={{ fontWeight: 600 }}>
                    {aiScore.score}/100
                  </Typography>
                  <Chip label={aiScore.stance} size="small" />
                </Box>
                <Typography variant="body2" sx={{ mb: 2, color: themeColors.textSecondary }}>
                  {aiScore.verdict}
                </Typography>
                <Typography variant="subtitle2" sx={{ color: themeColors.success }}>
                  Bull case
                </Typography>
                <Typography variant="body2" sx={{ mb: 2, color: themeColors.textSecondary }}>
                  {aiScore.bull || "—"}
                </Typography>
                <Typography variant="subtitle2" sx={{ color: themeColors.error }}>
                  Bear case
                </Typography>
                <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
                  {aiScore.bear || "—"}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ display: "block", mt: 2, color: themeColors.textMuted }}
                >
                  Research only — not financial advice. Never places orders.
                </Typography>
              </Box>
            )
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
