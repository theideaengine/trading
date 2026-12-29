"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Skeleton,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { MenuBook, Psychology, Close, Edit, Image as ImageIcon, Replay } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";
import { isMinorUnit } from "@/lib/services/fxUnits";

interface JournalEntryView {
  id: string;
  portfolioId: string;
  ticker: string;
  entryDate: string;
  exitDate: string | null;
  direction: "long" | "short";
  plannedStop: number | null;
  plannedTarget: number | null;
  tags: string[];
  notes: string | null;
  hasScreenshot: boolean;
}
interface Excursions {
  maePct: number;
  mfePct: number;
  maeR: number | null;
  mfeR: number | null;
  capturePct: number | null;
  bars: number;
}
interface ClosedTrade {
  portfolioId: string;
  portfolioName: string;
  signature: string;
  ticker: string;
  direction: "long" | "short";
  shares: number;
  entryPrice: number;
  exitPrice: number;
  entryDate: string;
  exitDate: string;
  holdingDays: number;
  pnl: number;
  currency?: string | null;
  returnPct: number;
  entry: JournalEntryView | null;
  rMultiple: number | null;
  excursions: Excursions | null;
}
interface Stats {
  closedCount: number;
  openPositions: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPnl: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  profitFactor: number | null;
  avgReturnPct: number;
  avgHoldingDays: number;
  bestPnl: number;
  worstPnl: number;
  fxExcluded?: number;
  rExpectancy: number | null;
  rCount: number;
}
interface PriceData {
  fetched: string[];
  failed: { symbol: string; error: string }[];
  pending: string[];
}
interface ReplayResult {
  rule: string;
  exitDay: string | null;
  exitPrice: number | null;
  r: number | null;
  reason: "target" | "stop" | "trail" | "time" | "end-of-data" | "no-data";
  gapFill: boolean;
}
interface ReplayRow {
  ticker: string;
  portfolioName: string;
  direction: "long" | "short";
  entryDate: string;
  exitDate: string;
  riskFrom: "stop" | "atr" | null;
  actualR: number | null;
  results: ReplayResult[];
}
interface ReplaySummary {
  rule: string;
  label: string;
  count: number;
  avgR: number | null;
  actualAvgR: number | null;
  gapFills: number;
}
interface ReplayData {
  rules: { code: string; label: string }[];
  rows: ReplayRow[];
  summary: ReplaySummary[];
  priceData: PriceData;
}

const REPLAY_RULES: { code: string; label: string }[] = [
  { code: "r1", label: "Target 1R" },
  { code: "r2", label: "Target 2R" },
  { code: "r3", label: "Target 3R" },
  { code: "trail2", label: "Trail 2×ATR" },
  { code: "trail3", label: "Trail 3×ATR" },
  { code: "hold5", label: "Hold 5d" },
  { code: "hold10", label: "Hold 10d" },
];
const DEFAULT_RULES = ["r1", "r2", "trail2", "hold5"];

const money = (n: number, signed = false, ccy = "USD") => {
  // Pence keep their own unit: "GBp" upper-cased would read as pounds.
  if (isMinorUnit(ccy)) return `${signed && n >= 0 ? "+" : ""}${formatPrice(n, ccy, 0)}`;
  let code = ccy.toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) code = "USD";
  const s = n.toLocaleString("en-GB", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 0,
  });
  return signed && n >= 0 ? `+${s}` : s;
};
const date = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    year: "2-digit",
    month: "short",
    day: "numeric",
  });
const fmtR = (r: number | null | undefined) => (r == null ? "—" : `${r >= 0 ? "+" : ""}${r.toFixed(2)}R`);
const fmtPct = (p: number | null | undefined, digits = 1) =>
  p == null ? "—" : `${p >= 0 ? "+" : ""}${p.toFixed(digits)}%`;

function StatCard({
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
    <Card sx={{ height: "100%" }}>
      <CardContent>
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
          sx={{
            fontWeight: 600,
            fontSize: "1.6rem",
            lineHeight: 1.2,
            color: color ?? themeColors.ink,
          }}
        >
          {value}
        </Typography>
        {sub && (
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            {sub}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

interface CoachState {
  open: boolean;
  loading: boolean;
  ticker: string;
  text: string | null;
  error: string | null;
}

interface EditState {
  open: boolean;
  trade: ClosedTrade | null;
  stop: string;
  target: string;
  tags: string;
  notes: string;
  file: File | null;
  saving: boolean;
  error: string | null;
}

const EMPTY_EDIT: EditState = {
  open: false,
  trade: null,
  stop: "",
  target: "",
  tags: "",
  notes: "",
  file: null,
  saving: false,
  error: null,
};

export default function JournalPage() {
  const [trades, setTrades] = useState<ClosedTrade[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [unmatched, setUnmatched] = useState<JournalEntryView[]>([]);
  const [priceData, setPriceData] = useState<PriceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<0 | 1>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [edit, setEdit] = useState<EditState>(EMPTY_EDIT);
  const [replayRules, setReplayRules] = useState<string[]>(DEFAULT_RULES);
  const [replay, setReplay] = useState<ReplayData | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [coach, setCoach] = useState<CoachState>({
    open: false,
    loading: false,
    ticker: "",
    text: null,
    error: null,
  });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/trades/journal");
      const json = await res.json();
      if (json.success) {
        setTrades(json.data.closedTrades);
        setStats(json.data.stats);
        setTags(json.data.tags ?? []);
        setUnmatched(json.data.unmatched ?? []);
        setPriceData(json.data.priceData ?? null);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runReplay = useCallback(async (rules: string[]) => {
    if (!rules.length) return;
    setReplayLoading(true);
    setReplayError(null);
    try {
      const res = await fetch(`/api/trades/journal/replay?rules=${encodeURIComponent(rules.join(","))}`);
      const json = await res.json();
      if (json.success) setReplay(json.data);
      else setReplayError(json.error || "Replay unavailable.");
    } catch {
      setReplayError("Replay unavailable.");
    }
    setReplayLoading(false);
  }, []);

  useEffect(() => {
    if (tab === 1 && !replay && !replayLoading) void runReplay(replayRules);
  }, [tab, replay, replayLoading, replayRules, runReplay]);

  const coachReview = async (t: ClosedTrade) => {
    setCoach({ open: true, loading: true, ticker: t.ticker, text: null, error: null });
    try {
      const res = await fetch("/api/learn/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: t.ticker,
          direction: t.direction,
          shares: t.shares,
          entryPrice: t.entryPrice,
          exitPrice: t.exitPrice,
          entryDate: t.entryDate,
          exitDate: t.exitDate,
          holdingDays: t.holdingDays,
          pnl: t.pnl,
          returnPct: t.returnPct,
        }),
      });
      const json = await res.json();
      if (json.success && json.data?.review) {
        setCoach((c) => ({ ...c, loading: false, text: json.data.review }));
      } else {
        setCoach((c) => ({
          ...c,
          loading: false,
          error: json.error || "Coach review unavailable.",
        }));
      }
    } catch {
      setCoach((c) => ({
        ...c,
        loading: false,
        error: "Coach review unavailable — AI is off or not reachable (see the README).",
      }));
    }
  };

  const openEdit = (t: ClosedTrade) =>
    setEdit({
      ...EMPTY_EDIT,
      open: true,
      trade: t,
      stop: t.entry?.plannedStop != null ? String(t.entry.plannedStop) : "",
      target: t.entry?.plannedTarget != null ? String(t.entry.plannedTarget) : "",
      tags: t.entry?.tags.join(", ") ?? "",
      notes: t.entry?.notes ?? "",
    });

  const saveEdit = async () => {
    const t = edit.trade;
    if (!t) return;
    const num = (s: string): number | null => {
      const v = s.trim();
      if (!v) return null;
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : Number.NaN;
    };
    const stop = num(edit.stop);
    const target = num(edit.target);
    if (Number.isNaN(stop) || Number.isNaN(target)) {
      setEdit((e) => ({ ...e, error: "Stop and target must be positive numbers." }));
      return;
    }
    setEdit((e) => ({ ...e, saving: true, error: null }));
    try {
      const res = await fetch("/api/trades/journal/entry", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portfolioId: t.portfolioId,
          ticker: t.ticker,
          entryDate: t.entryDate,
          exitDate: t.exitDate,
          direction: t.direction,
          plannedStop: stop,
          plannedTarget: target,
          tags: edit.tags
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          notes: edit.notes,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setEdit((e) => ({ ...e, saving: false, error: json.error || "Save failed." }));
        return;
      }
      if (edit.file) {
        const form = new FormData();
        form.append("file", edit.file);
        const up = await fetch(`/api/trades/journal/entry/${json.data.id}/screenshot`, {
          method: "POST",
          body: form,
        });
        const upJson = await up.json();
        if (!upJson.success) {
          setEdit((e) => ({ ...e, saving: false, error: upJson.error || "Screenshot upload failed." }));
          await load();
          return;
        }
      }
      setEdit(EMPTY_EDIT);
      setReplay(null); // a changed stop changes the replay's risk unit
      await load();
    } catch {
      setEdit((e) => ({ ...e, saving: false, error: "Save failed." }));
    }
  };

  const toggleTag = (tag: string) =>
    setSelectedTags((s) => (s.includes(tag) ? s.filter((x) => x !== tag) : [...s, tag]));

  const visible = useMemo(
    () =>
      selectedTags.length
        ? trades.filter((t) => selectedTags.every((tag) => t.entry?.tags.includes(tag)))
        : trades,
    [trades, selectedTags],
  );

  const captureAvg = useMemo(() => {
    const xs = trades.map((t) => t.excursions?.capturePct).filter((x): x is number => x != null);
    return xs.length ? { avg: xs.reduce((s, x) => s + x, 0) / xs.length, n: xs.length } : null;
  }, [trades]);

  const pnlColor = (n: number) => (n >= 0 ? themeColors.success : themeColors.error);
  const rColor = (r: number | null) => (r == null ? themeColors.textMuted : pnlColor(r));

  const headers: { h: string; right?: boolean; tip?: string }[] = [
    { h: "Ticker" },
    { h: "Book" },
    { h: "Dir" },
    { h: "Shares", right: true },
    { h: "Entry", right: true },
    { h: "Exit", right: true },
    { h: "Hold", right: true },
    { h: "Return", right: true },
    { h: "P&L", right: true },
    { h: "R", right: true, tip: "Result ÷ planned risk (entry − stop). Needs a stop on the entry." },
    { h: "MAE", right: true, tip: "Max adverse excursion over the hold, daily bars (cash prices)." },
    { h: "MFE", right: true, tip: "Max favourable excursion over the hold, daily bars (cash prices)." },
    { h: "Tags" },
    { h: "Closed" },
    { h: "" },
  ];

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <MenuBook sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Trade Journal
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Round-trip trades rebuilt from your executions (FIFO) with expectancy, R-multiples and
          MAE/MFE. Add the planned stop, target and tags per trade to turn P&amp;L into process review.
        </Typography>
      </Box>

      {loading ? (
        <Grid container spacing={2}>
          {[0, 1, 2, 3].map((i) => (
            <Grid key={i} size={{ xs: 6, md: 3 }}>
              <Skeleton variant="rounded" height={110} sx={{ borderRadius: "var(--card-radius)" }} />
            </Grid>
          ))}
          <Grid size={12}>
            <Skeleton variant="rounded" height={300} sx={{ borderRadius: "var(--card-radius)" }} />
          </Grid>
        </Grid>
      ) : !stats || stats.closedCount === 0 ? (
        <Card>
          <CardContent sx={{ textAlign: "center", py: 5 }}>
            <Typography sx={{ color: themeColors.textMuted }}>
              No closed round-trips yet. Once you have matching BUY and SELL
              executions, expectancy stats appear here.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 1 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="Win rate"
                value={`${(stats.winRate * 100).toFixed(0)}%`}
                sub={`${stats.wins}W / ${stats.losses}L · ${stats.closedCount} trades`}
                color={stats.winRate >= 0.5 ? themeColors.success : themeColors.ink}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="Expectancy / trade"
                value={money(stats.expectancy, true)}
                sub="avg P&L per round-trip"
                color={pnlColor(stats.expectancy)}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="Profit factor"
                value={stats.profitFactor == null ? "∞" : stats.profitFactor.toFixed(2)}
                sub="gross win ÷ gross loss"
                color={(stats.profitFactor ?? 99) >= 1 ? themeColors.success : themeColors.error}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="Total P&L"
                value={money(stats.totalPnl, true)}
                sub={`USD · ${stats.openPositions} open position${stats.openPositions === 1 ? "" : "s"}${stats.fxExcluded ? ` · ${stats.fxExcluded} left out (no FX rate)` : ""}`}
                color={pnlColor(stats.totalPnl)}
              />
            </Grid>
          </Grid>

          <Grid container spacing={2} sx={{ mb: 1 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard label="Avg win" value={money(stats.avgWin, true)} color={themeColors.success} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard label="Avg loss" value={money(stats.avgLoss, true)} color={themeColors.error} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="Avg return"
                value={fmtPct(stats.avgReturnPct, 2)}
                color={pnlColor(stats.avgReturnPct)}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="Avg hold"
                value={`${stats.avgHoldingDays.toFixed(0)}d`}
                sub={`best ${money(stats.bestPnl, true)} · worst ${money(stats.worstPnl, true)}`}
              />
            </Grid>
          </Grid>

          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="R-expectancy"
                value={fmtR(stats.rExpectancy)}
                sub={
                  stats.rCount
                    ? `avg R over ${stats.rCount} trade${stats.rCount === 1 ? "" : "s"} with a stop`
                    : "no trade has a planned stop yet — add one via Edit"
                }
                color={rColor(stats.rExpectancy)}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <StatCard
                label="MFE captured"
                value={captureAvg ? `${captureAvg.avg.toFixed(0)}%` : "—"}
                sub={
                  captureAvg
                    ? `avg share of the best available move kept · ${captureAvg.n} trade${captureAvg.n === 1 ? "" : "s"}`
                    : priceData?.pending.length
                      ? "daily bars still loading — reload in a minute"
                      : "needs daily bars over the hold"
                }
                color={captureAvg ? themeColors.sea : themeColors.textMuted}
              />
            </Grid>
          </Grid>

          {priceData && priceData.failed.length > 0 && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Daily bars unavailable for {priceData.failed.map((f) => f.symbol).join(", ")} — MAE/MFE and replay
              skip those trades.
            </Alert>
          )}

          <Tabs value={tab} onChange={(_, v: 0 | 1) => setTab(v)} sx={{ mb: 2 }}>
            <Tab label="Round-trips" />
            <Tab label="Historical replay" icon={<Replay fontSize="small" />} iconPosition="start" />
          </Tabs>

          {tab === 0 && (
            <>
              {tags.length > 0 && (
                <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
                  <Typography variant="caption" sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
                    TAGS
                  </Typography>
                  {tags.map((tag) => (
                    <Chip
                      key={tag}
                      label={tag}
                      size="small"
                      clickable
                      onClick={() => toggleTag(tag)}
                      sx={{
                        fontWeight: 600,
                        bgcolor: selectedTags.includes(tag) ? themeColors.clay : undefined,
                        color: selectedTags.includes(tag) ? "#071b2b" : undefined,
                      }}
                    />
                  ))}
                  {selectedTags.length > 0 && (
                    <Button size="small" onClick={() => setSelectedTags([])}>
                      clear
                    </Button>
                  )}
                </Stack>
              )}

              <Card>
                <CardContent>
                  <Typography variant="h6" sx={{ fontWeight: 600, mb: 1.5 }}>
                    Closed Round-Trips
                    {selectedTags.length > 0 && (
                      <Typography component="span" variant="caption" sx={{ color: themeColors.textMuted, ml: 1 }}>
                        {visible.length} of {trades.length}
                      </Typography>
                    )}
                  </Typography>
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          {headers.map(({ h, right, tip }) => (
                            <TableCell
                              key={h || "actions"}
                              sx={{ color: themeColors.textMuted, fontWeight: 600 }}
                              align={right ? "right" : "left"}
                            >
                              {tip ? (
                                <Tooltip title={tip}>
                                  <span style={{ borderBottom: "1px dotted", cursor: "help" }}>{h}</span>
                                </Tooltip>
                              ) : (
                                h
                              )}
                            </TableCell>
                          ))}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {visible.map((t) => (
                          <TableRow key={t.signature} hover>
                            <TableCell sx={{ fontWeight: 600, color: themeColors.clay }}>{t.ticker}</TableCell>
                            <TableCell sx={{ color: themeColors.textMuted, whiteSpace: "nowrap" }}>
                              {t.portfolioName}
                            </TableCell>
                            <TableCell>
                              <Chip
                                label={t.direction}
                                size="small"
                                sx={{
                                  height: 20,
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  bgcolor: t.direction === "long" ? "rgba(110, 224, 196,0.10)" : "rgba(255, 133, 147,0.10)",
                                  color: t.direction === "long" ? themeColors.success : themeColors.error,
                                }}
                              />
                            </TableCell>
                            <TableCell align="right">{t.shares.toLocaleString()}</TableCell>
                            <TableCell align="right">{formatPrice(t.entryPrice, t.currency)}</TableCell>
                            <TableCell align="right">{formatPrice(t.exitPrice, t.currency)}</TableCell>
                            <TableCell align="right">{t.holdingDays}d</TableCell>
                            <TableCell align="right" sx={{ color: pnlColor(t.returnPct), fontWeight: 600 }}>
                              {fmtPct(t.returnPct)}
                            </TableCell>
                            <TableCell align="right" sx={{ color: pnlColor(t.pnl), fontWeight: 600 }}>
                              {money(t.pnl, true, t.currency ?? "USD")}
                            </TableCell>
                            <TableCell align="right" sx={{ color: rColor(t.rMultiple), fontWeight: 600 }}>
                              {t.rMultiple == null ? (
                                <Tooltip title="No planned stop on this trade — set one via Edit">
                                  <span>—</span>
                                </Tooltip>
                              ) : (
                                fmtR(t.rMultiple)
                              )}
                            </TableCell>
                            <TableCell align="right" sx={{ color: themeColors.error }}>
                              {t.excursions ? (
                                <Tooltip title={t.excursions.maeR != null ? `${fmtR(t.excursions.maeR)} · ${t.excursions.bars} bars` : `${t.excursions.bars} bars`}>
                                  <span>{fmtPct(t.excursions.maePct)}</span>
                                </Tooltip>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell align="right" sx={{ color: themeColors.success }}>
                              {t.excursions ? (
                                <Tooltip
                                  title={
                                    (t.excursions.mfeR != null ? `${fmtR(t.excursions.mfeR)} · ` : "") +
                                    (t.excursions.capturePct != null
                                      ? `${t.excursions.capturePct.toFixed(0)}% captured`
                                      : "no favourable move")
                                  }
                                >
                                  <span>{fmtPct(t.excursions.mfePct)}</span>
                                </Tooltip>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell>
                              <Stack direction="row" spacing={0.5} sx={{ flexWrap: "wrap", rowGap: 0.5 }}>
                                {(t.entry?.tags ?? []).map((tag) => (
                                  <Chip key={tag} label={tag} size="small" sx={{ height: 18, fontSize: "0.75rem" }} />
                                ))}
                                {t.entry?.hasScreenshot && (
                                  <Tooltip title="Chart screenshot attached">
                                    <ImageIcon sx={{ fontSize: 16, color: themeColors.sea }} />
                                  </Tooltip>
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell sx={{ color: themeColors.textMuted, whiteSpace: "nowrap" }}>
                              {date(t.exitDate)}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                              <Tooltip title="Edit plan, tags, notes, screenshot">
                                <IconButton size="small" onClick={() => openEdit(t)} sx={{ color: themeColors.clay }}>
                                  <Edit sx={{ fontSize: 18 }} />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title="AI coach review — process, not outcome">
                                <IconButton size="small" onClick={() => coachReview(t)} sx={{ color: themeColors.sea }}>
                                  <Psychology sx={{ fontSize: 19 }} />
                                </IconButton>
                              </Tooltip>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </CardContent>
              </Card>

              {unmatched.length > 0 && (
                <Card sx={{ mt: 2 }}>
                  <CardContent>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                      Unmatched journal entries
                    </Typography>
                    <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}>
                      Their round-trip no longer exists (a trade was edited or deleted). Kept, never deleted.
                    </Typography>
                    {unmatched.map((u) => (
                      <Typography key={u.id} variant="body2">
                        {u.ticker} · {u.direction} · entry {date(u.entryDate)}
                        {u.tags.length ? ` · ${u.tags.join(", ")}` : ""}
                      </Typography>
                    ))}
                  </CardContent>
                </Card>
              )}
            </>
          )}

          {tab === 1 && (
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  Historical replay
                </Typography>
                <Typography variant="body2" sx={{ color: themeColors.textSecondary, mb: 2 }}>
                  What each closed trade would have returned under another exit rule, in R, on daily Yahoo cash
                  bars. The risk unit is the planned stop, or 1×ATR(14) at entry when there is none. Entry day
                  skipped; stop beats target inside one bar; a gap fills at the close (marked gap). CFD fills differ
                  from cash prices. Process review of past trades only.
                </Typography>

                <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
                  <Typography variant="caption" sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
                    RULES
                  </Typography>
                  {REPLAY_RULES.map((r) => {
                    const on = replayRules.includes(r.code);
                    return (
                      <Chip
                        key={r.code}
                        label={r.label}
                        size="small"
                        clickable
                        onClick={() =>
                          setReplayRules((s) =>
                            on ? s.filter((x) => x !== r.code) : s.length >= 6 ? s : [...s, r.code],
                          )
                        }
                        sx={{ fontWeight: 600, bgcolor: on ? themeColors.sea : undefined, color: on ? "#071b2b" : undefined }}
                      />
                    );
                  })}
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={replayLoading || !replayRules.length}
                    onClick={() => runReplay(replayRules)}
                  >
                    Run replay
                  </Button>
                </Stack>

                {replayError && (
                  <Alert severity="warning" sx={{ mb: 2 }}>
                    {replayError}
                  </Alert>
                )}
                {replayLoading && (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 2 }}>
                    <CircularProgress size={20} />
                    <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                      Replaying on daily bars…
                    </Typography>
                  </Box>
                )}

                {replay && !replayLoading && (
                  <>
                    <Grid container spacing={2} sx={{ mb: 2 }}>
                      {replay.summary.map((s) => (
                        <Grid key={s.rule} size={{ xs: 6, md: 3 }}>
                          <StatCard
                            label={s.label}
                            value={fmtR(s.avgR)}
                            sub={
                              s.count
                                ? `actual ${fmtR(s.actualAvgR)} · ${s.count} trade${s.count === 1 ? "" : "s"}${s.gapFills ? ` · ${s.gapFills} gap` : ""}`
                                : "no bars"
                            }
                            color={rColor(s.avgR)}
                          />
                        </Grid>
                      ))}
                    </Grid>

                    <TableContainer>
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            {["Ticker", "Book", "Dir", "Entry", "Risk unit", "Actual"].map((h) => (
                              <TableCell key={h} sx={{ color: themeColors.textMuted, fontWeight: 600 }} align={h === "Actual" ? "right" : "left"}>
                                {h}
                              </TableCell>
                            ))}
                            {replay.rules.map((r) => (
                              <TableCell key={r.code} align="right" sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
                                {r.label}
                              </TableCell>
                            ))}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {replay.rows.map((row, i) => (
                            <TableRow key={`${row.ticker}-${row.entryDate}-${i}`} hover>
                              <TableCell sx={{ fontWeight: 600, color: themeColors.clay }}>{row.ticker}</TableCell>
                              <TableCell sx={{ color: themeColors.textMuted, whiteSpace: "nowrap" }}>{row.portfolioName}</TableCell>
                              <TableCell>{row.direction}</TableCell>
                              <TableCell sx={{ whiteSpace: "nowrap" }}>{date(row.entryDate)}</TableCell>
                              <TableCell sx={{ color: themeColors.textMuted }}>
                                {row.riskFrom === "stop" ? "planned stop" : row.riskFrom === "atr" ? "1×ATR(14)" : "—"}
                              </TableCell>
                              <TableCell align="right" sx={{ color: rColor(row.actualR), fontWeight: 600 }}>
                                {fmtR(row.actualR)}
                              </TableCell>
                              {row.results.map((res) => (
                                <TableCell key={res.rule} align="right" sx={{ color: rColor(res.r), fontWeight: 600 }}>
                                  <Tooltip
                                    title={
                                      res.exitDay
                                        ? `${res.reason} · ${res.exitDay} @ ${res.exitPrice?.toFixed(2)}${res.gapFill ? " (gap fill at close)" : ""}`
                                        : "no bars after the entry"
                                    }
                                  >
                                    <span>
                                      {fmtR(res.r)}
                                      {res.gapFill ? " gap" : ""}
                                    </span>
                                  </Tooltip>
                                </TableCell>
                              ))}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Edit plan dialog */}
      <Dialog open={edit.open} onClose={() => (edit.saving ? undefined : setEdit(EMPTY_EDIT))} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 6 }}>
          <Edit sx={{ color: themeColors.clay }} />
          {edit.trade ? `${edit.trade.ticker} · ${edit.trade.direction} · ${date(edit.trade.entryDate)}` : "Edit"}
          <IconButton onClick={() => setEdit(EMPTY_EDIT)} sx={{ position: "absolute", right: 8, top: 8 }} size="small">
            <Close fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Stack direction="row" spacing={2}>
              <TextField
                label="Planned stop"
                value={edit.stop}
                onChange={(e) => setEdit((s) => ({ ...s, stop: e.target.value }))}
                size="small"
                fullWidth
                slotProps={{ htmlInput: { inputMode: "decimal" } }}
                helperText={edit.trade ? `entry ${formatPrice(edit.trade.entryPrice, edit.trade.currency)}` : undefined}
              />
              <TextField
                label="Planned target"
                value={edit.target}
                onChange={(e) => setEdit((s) => ({ ...s, target: e.target.value }))}
                size="small"
                fullWidth
                slotProps={{ htmlInput: { inputMode: "decimal" } }}
              />
            </Stack>
            <TextField
              label="Tags (comma-separated)"
              value={edit.tags}
              onChange={(e) => setEdit((s) => ({ ...s, tags: e.target.value }))}
              size="small"
              fullWidth
              helperText="e.g. breakout, pullback, fomo, news — max 12"
            />
            <TextField
              label="Notes"
              value={edit.notes}
              onChange={(e) => setEdit((s) => ({ ...s, notes: e.target.value }))}
              size="small"
              fullWidth
              multiline
              minRows={3}
              slotProps={{ htmlInput: { maxLength: 4000 } }}
            />
            <Box>
              <Button component="label" size="small" variant="outlined" startIcon={<ImageIcon />}>
                {edit.file ? edit.file.name : edit.trade?.entry?.hasScreenshot ? "Replace screenshot" : "Attach screenshot"}
                <input
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => setEdit((s) => ({ ...s, file: e.target.files?.[0] ?? null }))}
                />
              </Button>
              <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mt: 0.5 }}>
                PNG/JPEG/WebP ≤ 2 MB, stored on the private journal volume.
              </Typography>
              {edit.trade?.entry?.hasScreenshot && !edit.file && (
                <Box
                  component="img"
                  alt="chart screenshot"
                  src={`/api/trades/journal/entry/${edit.trade.entry.id}/screenshot`}
                  sx={{ mt: 1, maxWidth: "100%", borderRadius: 2, border: themeColors.line ? `1px solid ${themeColors.line}` : undefined }}
                />
              )}
            </Box>
            {edit.error && (
              <Typography variant="body2" sx={{ color: themeColors.error }}>
                {edit.error}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEdit(EMPTY_EDIT)} disabled={edit.saving}>
            Cancel
          </Button>
          <Button onClick={saveEdit} variant="contained" disabled={edit.saving}>
            {edit.saving ? "Saving…" : "Save"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* AI coach review dialog */}
      <Dialog
        open={coach.open}
        onClose={() => setCoach((c) => ({ ...c, open: false }))}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle
          sx={{ display: "flex", alignItems: "center", gap: 1, pr: 6 }}
        >
          <Psychology sx={{ color: themeColors.sea }} />
          Coach review — {coach.ticker}
          <IconButton
            onClick={() => setCoach((c) => ({ ...c, open: false }))}
            sx={{ position: "absolute", right: 8, top: 8 }}
            size="small"
          >
            <Close fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {coach.loading && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 2 }}>
              <CircularProgress size={20} />
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                Reading the chart context (trend, RSI, MFE/MAE) and reviewing
                the process…
              </Typography>
            </Box>
          )}
          {coach.error && (
            <Typography variant="body2" sx={{ color: themeColors.error, py: 1 }}>
              {coach.error}
            </Typography>
          )}
          {coach.text && (
            <>
              <Typography
                variant="body1"
                sx={{ whiteSpace: "pre-line", lineHeight: 1.7 }}
              >
                {coach.text}
              </Typography>
              <Typography
                variant="caption"
                sx={{ color: themeColors.textMuted, display: "block", mt: 2 }}
              >
                Reviews the past trade&apos;s process only — research/education,
                never advice on a live position.
              </Typography>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
