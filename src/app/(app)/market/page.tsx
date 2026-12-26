"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  Skeleton,
  Button,
  CircularProgress,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  Public,
  CheckCircle,
  Cancel,
  TrendingUp,
  TrendingDown,
  AutoAwesome,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

interface Sector {
  sym: string;
  name: string;
  price: number;
  changePct: number;
  mom1m: number;
  rsVsSpy: number;
  aboveSma50: boolean;
}
interface CalEvent {
  date: string;
  name: string;
  importance: "high" | "medium" | "low";
}
interface Overview {
  asOf: string;
  regime: {
    spyPrice: number;
    spyChangePct: number;
    spySma50: number | null;
    spySma200: number | null;
    aboveSma50: boolean;
    aboveSma200: boolean;
    trend: "Bullish" | "Bearish" | "Mixed";
    vix: number | null;
    vixLabel: "Calm" | "Elevated" | "High" | null;
  };
  breadth: {
    advancers: number;
    decliners: number;
    total: number;
    pctGreen: number;
    net: number;
  };
  sectors: Sector[];
}

const pct = (n: number, signed = true) =>
  `${signed && n >= 0 ? "+" : ""}${n.toFixed(2)}%`;

// Heat tint from momentum: stronger move = stronger tint (green up / red down).
function heat(mom: number): string {
  const intensity = Math.min(Math.abs(mom) / 10, 1);
  const a = 0.06 + 0.14 * intensity;
  return mom >= 0 ? `rgba(110, 224, 196,${a})` : `rgba(255, 133, 147,${a})`;
}

function RegimeChip({ ok, label }: { ok: boolean; label: string }) {
  const c = ok ? themeColors.success : themeColors.error;
  return (
    <Chip
      icon={
        ok ? (
          <CheckCircle sx={{ fontSize: 16, color: `${c} !important` }} />
        ) : (
          <Cancel sx={{ fontSize: 16, color: `${c} !important` }} />
        )
      }
      label={label}
      size="small"
      sx={{
        bgcolor: ok ? "rgba(110, 224, 196,0.10)" : "rgba(255, 133, 147,0.10)",
        color: c,
        fontWeight: 600,
        border: "none",
      }}
    />
  );
}

export default function MarketPage() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [brief, setBrief] = useState<string | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefErr, setBriefErr] = useState<string | null>(null);
  const [calendar, setCalendar] = useState<CalEvent[]>([]);
  const [calConfigured, setCalConfigured] = useState(true);
  // Captured once at mount — calling Date.now() during render (in the calendar
  // map below) violates react-hooks/purity; a state initializer is the allowed
  // place to read the clock.
  const [nowMs] = useState(() => Date.now());

  const loadBrief = async () => {
    setBriefLoading(true);
    setBriefErr(null);
    try {
      const res = await fetch("/api/market/brief");
      const json = await res.json();
      if (json.success) setBrief(json.data.brief);
      else setBriefErr(json.error || "AI brief unavailable.");
    } catch {
      setBriefErr("AI brief unavailable — AI is off or not reachable (see the README).");
    }
    setBriefLoading(false);
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/market/overview");
        const json = await res.json();
        if (json.success) setData(json.data);
        else setError(true);
      } catch {
        setError(true);
      }
      setLoading(false);
    })();

    (async () => {
      try {
        const res = await fetch("/api/market/calendar");
        const json = await res.json();
        if (json.success) {
          setCalendar(json.data.events ?? []);
          setCalConfigured(json.data.configured !== false);
        }
      } catch {
        /* calendar is non-critical */
      }
    })();
  }, []);

  const trendColor = (t: string) =>
    t === "Bullish"
      ? themeColors.success
      : t === "Bearish"
        ? themeColors.error
        : themeColors.warning;
  const vixColor = (l: string | null) =>
    l === "Calm"
      ? themeColors.success
      : l === "High"
        ? themeColors.error
        : themeColors.warning;

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Public sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Market
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Top-down context — regime, breadth & sector rotation. Read the market
          before the stock.
        </Typography>
      </Box>

      {loading ? (
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, md: 7 }}>
            <Skeleton variant="rounded" height={180} sx={{ borderRadius: "var(--card-radius)" }} />
          </Grid>
          <Grid size={{ xs: 12, md: 5 }}>
            <Skeleton variant="rounded" height={180} sx={{ borderRadius: "var(--card-radius)" }} />
          </Grid>
          <Grid size={12}>
            <Skeleton variant="rounded" height={260} sx={{ borderRadius: "var(--card-radius)" }} />
          </Grid>
        </Grid>
      ) : error || !data ? (
        <Card>
          <CardContent sx={{ textAlign: "center", py: 4 }}>
            <Typography sx={{ color: themeColors.textMuted }}>
              Market data unavailable — Yahoo Finance did not respond. Try again
              shortly.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Grid container spacing={3}>
          {/* ── Daily AI brief ─────────────────────────────────── */}
          <Grid size={12}>
            <Card>
              <CardContent>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 1,
                    mb: brief || briefErr ? 1.5 : 0,
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <AutoAwesome sx={{ color: themeColors.gold }} />
                    <Typography variant="h6" sx={{ fontWeight: 600 }}>
                      Daily AI Brief
                    </Typography>
                  </Box>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={loadBrief}
                    disabled={briefLoading}
                    startIcon={
                      briefLoading ? (
                        <CircularProgress size={16} color="inherit" />
                      ) : (
                        <AutoAwesome />
                      )
                    }
                  >
                    {briefLoading
                      ? "Analysing…"
                      : brief
                        ? "Regenerate"
                        : "Generate brief"}
                  </Button>
                </Box>
                {briefErr && (
                  <Typography sx={{ color: themeColors.error, fontSize: "0.9rem" }}>
                    {briefErr}
                  </Typography>
                )}
                {brief && (
                  <Typography
                    sx={{
                      color: themeColors.textSecondary,
                      lineHeight: 1.7,
                      whiteSpace: "pre-line",
                    }}
                  >
                    {brief}
                  </Typography>
                )}
                {!brief && !briefErr && !briefLoading && (
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted }}
                  >
                    Generate a top-down narrative from today&apos;s regime,
                    breadth & sector rotation (your local AI, optional).
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid>

          {/* ── Regime ─────────────────────────────────────────── */}
          <Grid size={{ xs: 12, md: 7 }}>
            <Card sx={{ height: "100%" }}>
              <CardContent>
                <Typography
                  variant="caption"
                  sx={{
                    color: themeColors.textMuted,
                    fontWeight: 600,
                  }}
                >
                  Market Regime · S&amp;P 500 (SPY)
                </Typography>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 1.5,
                    mt: 0.5,
                    flexWrap: "wrap",
                  }}
                >
                  <Typography sx={{ fontWeight: 600, fontSize: "2rem", color: themeColors.ink }}>
                    ${data.regime.spyPrice.toFixed(2)}
                  </Typography>
                  <Typography
                    sx={{
                      fontWeight: 600,
                      color:
                        data.regime.spyChangePct >= 0
                          ? themeColors.success
                          : themeColors.error,
                    }}
                  >
                    {pct(data.regime.spyChangePct)}
                  </Typography>
                  <Chip
                    label={data.regime.trend}
                    sx={{
                      ml: "auto",
                      bgcolor: `${trendColor(data.regime.trend)}22`,
                      color: trendColor(data.regime.trend),
                      fontWeight: 600,
                    }}
                  />
                </Box>
                <Box sx={{ display: "flex", gap: 1, mt: 2, flexWrap: "wrap" }}>
                  <RegimeChip ok={data.regime.aboveSma50} label="Above 50-DMA" />
                  <RegimeChip ok={data.regime.aboveSma200} label="Above 200-DMA" />
                  {data.regime.vix != null && (
                    <Chip
                      label={`VIX ${data.regime.vix.toFixed(1)} · ${data.regime.vixLabel}`}
                      size="small"
                      sx={{
                        bgcolor: `${vixColor(data.regime.vixLabel)}1a`,
                        color: vixColor(data.regime.vixLabel),
                        fontWeight: 600,
                      }}
                    />
                  )}
                </Box>
                <Typography
                  variant="caption"
                  sx={{ color: themeColors.textMuted, display: "block", mt: 2 }}
                >
                  {data.regime.trend === "Bullish"
                    ? "Trend up — index above both moving averages. Favour the long side."
                    : data.regime.trend === "Bearish"
                      ? "Trend down — index below both moving averages. Caution / reduce size."
                      : "Mixed — index between its moving averages. No clear trend; be selective."}
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          {/* ── Breadth ────────────────────────────────────────── */}
          <Grid size={{ xs: 12, md: 5 }}>
            <Card sx={{ height: "100%" }}>
              <CardContent>
                <Typography
                  variant="caption"
                  sx={{
                    color: themeColors.textMuted,
                    fontWeight: 600,
                  }}
                >
                  Breadth · {data.breadth.total} names today
                </Typography>
                <Typography
                  sx={{
                    fontWeight: 600,
                    fontSize: "2rem",
                    mt: 0.5,
                    color:
                      data.breadth.pctGreen >= 50
                        ? themeColors.success
                        : themeColors.error,
                  }}
                >
                  {data.breadth.pctGreen.toFixed(0)}% green
                </Typography>
                {/* advancers vs decliners split bar */}
                <Box
                  sx={{
                    display: "flex",
                    height: 12,
                    borderRadius: "999px",
                    overflow: "hidden",
                    mt: 1.5,
                    bgcolor: themeColors.line,
                  }}
                >
                  <Box
                    sx={{
                      width: `${data.breadth.total ? (data.breadth.advancers / data.breadth.total) * 100 : 0}%`,
                      bgcolor: themeColors.success,
                    }}
                  />
                  <Box
                    sx={{
                      width: `${data.breadth.total ? (data.breadth.decliners / data.breadth.total) * 100 : 0}%`,
                      bgcolor: themeColors.error,
                    }}
                  />
                </Box>
                <Box
                  sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    mt: 1,
                  }}
                >
                  <Typography sx={{ color: themeColors.success, fontWeight: 600 }}>
                    ▲ {data.breadth.advancers} adv
                  </Typography>
                  <Typography
                    sx={{ color: themeColors.textMuted, fontWeight: 600 }}
                  >
                    net {data.breadth.net >= 0 ? "+" : ""}
                    {data.breadth.net}
                  </Typography>
                  <Typography sx={{ color: themeColors.error, fontWeight: 600 }}>
                    {data.breadth.decliners} dec ▼
                  </Typography>
                </Box>
              </CardContent>
            </Card>
          </Grid>

          {/* ── Sector rotation ────────────────────────────────── */}
          <Grid size={12}>
            <Card>
              <CardContent>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    mb: 2,
                    flexWrap: "wrap",
                    gap: 1,
                  }}
                >
                  <Typography variant="h6" sx={{ fontWeight: 600 }}>
                    Sector Rotation
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted }}
                  >
                    Ranked by 1-month momentum · RS = vs S&amp;P 500
                  </Typography>
                </Box>
                <Grid container spacing={1.5}>
                  {data.sectors.map((s) => {
                    const up = s.mom1m >= 0;
                    return (
                      <Grid key={s.sym} size={{ xs: 6, sm: 4, md: 3 }}>
                        <Box
                          onClick={() => router.push(`/stock/${s.sym}`)}
                          sx={{
                            cursor: "pointer",
                            p: 1.5,
                            borderRadius: "14px",
                            bgcolor: heat(s.mom1m),
                            border: `1px solid ${themeColors.line}`,
                            transition: "transform 0.15s ease",
                            "&:hover": { transform: "translateY(-2px)" },
                          }}
                        >
                          <Box
                            sx={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                            }}
                          >
                            <Typography
                              sx={{ fontWeight: 600, color: themeColors.ink }}
                            >
                              {s.sym}
                            </Typography>
                            {up ? (
                              <TrendingUp
                                sx={{ fontSize: 16, color: themeColors.success }}
                              />
                            ) : (
                              <TrendingDown
                                sx={{ fontSize: 16, color: themeColors.error }}
                              />
                            )}
                          </Box>
                          <Typography
                            variant="caption"
                            sx={{
                              color: themeColors.textSecondary,
                              display: "block",
                              mb: 0.5,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {s.name}
                          </Typography>
                          <Typography
                            sx={{
                              fontWeight: 600,
                              fontSize: "1.15rem",
                              color: up ? themeColors.success : themeColors.error,
                            }}
                          >
                            {pct(s.mom1m)}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{ color: themeColors.textSecondary }}
                          >
                            today {pct(s.changePct)} · RS {pct(s.rsVsSpy)}
                          </Typography>
                        </Box>
                      </Grid>
                    );
                  })}
                </Grid>
              </CardContent>
            </Card>
          </Grid>

          {/* ── Economic calendar ──────────────────────────────── */}
          <Grid size={12}>
            <Card>
              <CardContent>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    mb: 2,
                    flexWrap: "wrap",
                    gap: 1,
                  }}
                >
                  <Typography variant="h6" sx={{ fontWeight: 600 }}>
                    Economic Calendar
                  </Typography>
                  <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                    Next 45 days · US releases (FRED) · schedule only
                  </Typography>
                </Box>
                {!calConfigured ? (
                  <Typography sx={{ color: themeColors.textMuted }}>
                    Add a free FRED_API_KEY to show upcoming economic releases.
                  </Typography>
                ) : calendar.length === 0 ? (
                  <Typography sx={{ color: themeColors.textMuted }}>
                    No major US releases scheduled in the next 45 days.
                  </Typography>
                ) : (
                  <Box sx={{ display: "flex", flexDirection: "column" }}>
                    {calendar.map((e, i) => {
                      const d = new Date(e.date + "T00:00:00");
                      const days = Math.round(
                        (d.getTime() - nowMs) / 86_400_000,
                      );
                      const c =
                        e.importance === "high"
                          ? themeColors.clay
                          : e.importance === "medium"
                            ? themeColors.warning
                            : themeColors.textMuted;
                      return (
                        <Box
                          key={i}
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 1.5,
                            py: 1,
                            borderTop:
                              i === 0 ? "none" : `1px solid ${themeColors.line}`,
                          }}
                        >
                          <Box sx={{ minWidth: 96 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: "0.85rem" }}>
                              {d.toLocaleDateString(undefined, {
                                weekday: "short",
                                day: "numeric",
                                month: "short",
                              })}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{ color: themeColors.textMuted }}
                            >
                              {days <= 0 ? "today" : `in ${days}d`}
                            </Typography>
                          </Box>
                          <Box
                            sx={{
                              width: 8,
                              height: 8,
                              borderRadius: "50%",
                              bgcolor: c,
                              flexShrink: 0,
                            }}
                          />
                          <Typography sx={{ flexGrow: 1, color: themeColors.ink }}>
                            {e.name}
                          </Typography>
                          <Chip
                            label={e.importance}
                            size="small"
                            sx={{
                              height: 20,
                              fontSize: "0.8125rem",
                              fontWeight: 600,
                              bgcolor: `${c}1a`,
                              color: c,
                            }}
                          />
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}
    </>
  );
}
