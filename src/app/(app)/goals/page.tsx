"use client";

/* /goals — projection of today's book towards a target value.
 * Inputs persist per browser in localStorage `goals:v1`. Start value =
 * NAV in the base currency from /api/portfolio/live, optionally without the portfolios entered by hand.
 * Nominal base-currency amounts, no tax or inflation — a planning aid, not a forecast. */

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Card,
  CardContent,
  CircularProgress,
  FormControlLabel,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { themeColors } from "@/lib/theme-constants";
import {
  DEFAULT_BAND_PP,
  monthReached,
  monthsBetween,
  project,
  requiredMonthly,
  requiredRate,
} from "@/lib/services/goals";
import { useMoney } from "@/components/ui/BaseCurrency";

interface GoalsState {
  target: number;
  targetDate: string;
  monthly: number;
  annualRatePct: number;
  excludeCfd: boolean;
}

interface LiveBook {
  id: string;
  name: string;
  isManual: boolean;
  value: number | null;
}

const STORAGE_KEY = "goals:v1";

function defaultState(): GoalsState {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 10);
  return {
    target: 500_000,
    targetDate: d.toISOString().slice(0, 10),
    monthly: 0,
    annualRatePct: 6,
    excludeCfd: false,
  };
}

function readStored(): Partial<GoalsState> | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

function writeStored(s: GoalsState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* private window / blocked storage — inputs just are not remembered */
  }
}

/** 1.2K / 3.4M with the currency sign in front. */
const compactAmount = (n: number, sign: string) =>
  `${n < 0 ? "−" : ""}${sign}${Math.abs(n).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`;

function addMonths(m: number): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <Card sx={{ height: "100%" }}>
      <CardContent>
        <Typography variant="caption" sx={{ color: themeColors.textMuted, fontSize: "0.8125rem" }}>
          {label}
        </Typography>
        <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5, color: color ?? themeColors.ink }}>
          {value}
        </Typography>
        {sub && (
          <Typography variant="caption" sx={{ color: themeColors.textSecondary }}>
            {sub}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

export default function GoalsPage() {
  const { currency, sign, money } = useMoney();
  const compact = (n: number) => compactAmount(n, sign);
  const axis = "#9db1c2";
  const [state, setState] = useState<GoalsState>(defaultState);
  const [ready, setReady] = useState(false);
  const [books, setBooks] = useState<LiveBook[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Inputs: localStorage first, else generic defaults.
  useEffect(() => {
    const stored = readStored();
    if (stored) {
      setState((s) => ({ ...s, ...stored }));
      setReady(true);
      return;
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) writeStored(state);
  }, [state, ready]);

  useEffect(() => {
    let alive = true;
    fetch("/api/portfolio/live")
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (!j?.success) {
          setLoadError(j?.error || "Could not load the portfolio value.");
          return;
        }
        setBooks(
          (j.data.portfolios as LiveBook[]).map((p) => ({
            id: p.id,
            name: p.name,
            isManual: p.isManual,
            value: p.value,
          })),
        );
        setWarnings(j.data.warnings ?? []);
      })
      .catch(() => alive && setLoadError("Could not load the portfolio value."));
    return () => {
      alive = false;
    };
  }, []);

  const start = useMemo(() => {
    if (!books) return null;
    return books
      .filter((b) => !(state.excludeCfd && b.isManual))
      .reduce((s, b) => s + (b.value ?? 0), 0);
  }, [books, state.excludeCfd]);
  const hasManual = !!books?.some((b) => b.isManual);

  const targetDate = new Date(`${state.targetDate}T00:00:00Z`);
  const months = Number.isFinite(targetDate.getTime()) ? monthsBetween(new Date(), targetDate) : 0;

  const calc = useMemo(() => {
    if (start === null) return null;
    const horizon = Math.max(months, 12);
    const path = project({ start, monthly: state.monthly, annualRatePct: state.annualRatePct, months: horizon });
    const atTarget = path[Math.min(months, path.length - 1)];
    return {
      path,
      atTarget,
      reach: monthReached(path, state.target),
      reachLow: monthReached(path, state.target, "low"),
      needMonthly: requiredMonthly(start, state.target, state.annualRatePct, months),
      needRate: requiredRate(start, state.monthly, state.target, months),
    };
  }, [start, months, state.monthly, state.annualRatePct, state.target]);

  const set = <K extends keyof GoalsState>(k: K, v: GoalsState[K]) => setState((s) => ({ ...s, [k]: v }));
  const numField = (k: "target" | "monthly" | "annualRatePct", label: string, step: number, suffix?: string) => (
    <TextField
      label={label}
      type="number"
      size="small"
      fullWidth
      value={Number.isFinite(state[k]) ? state[k] : ""}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) set(k, n);
      }}
      slotProps={{ htmlInput: { step }, input: suffix ? { endAdornment: <Typography variant="caption">{suffix}</Typography> } : undefined }}
    />
  );

  const chartData =
    calc?.path.map((p) => ({
      month: p.month,
      label: addMonths(p.month),
      value: Math.round(p.value),
      band: [Math.round(p.low), Math.round(p.high)] as [number, number],
      contributed: Math.round(p.contributed),
    })) ?? [];

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" sx={{ fontWeight: 600 }}>
          Goals
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Where today&apos;s book gets to at a steady return and contribution. Nominal amounts in {currency}, before tax and inflation — a
          planning aid, not a forecast.
        </Typography>
      </Box>

      {loadError && <Alert severity="error" sx={{ mb: 2 }}>{loadError}</Alert>}
      {warnings.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {warnings.join(" ")}
        </Alert>
      )}

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Grid container spacing={2} sx={{ alignItems: "center" }}>
            <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>{numField("target", `Target value (${sign})`, 10_000)}</Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>
              <TextField
                label="Target date"
                type="date"
                size="small"
                fullWidth
                value={state.targetDate}
                onChange={(e) => e.target.value && set("targetDate", e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>{numField("monthly", `Monthly contribution (${sign})`, 100)}</Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>{numField("annualRatePct", "Expected return", 0.5, "%/yr")}</Grid>
            <Grid size={{ xs: 12, md: 2.4 }}>
              <FormControlLabel
                control={
                  <Switch
                    checked={state.excludeCfd}
                    disabled={!hasManual}
                    onChange={(e) => set("excludeCfd", e.target.checked)}
                  />
                }
                label={<Typography variant="body2">Leave out portfolios entered by hand</Typography>}
              />
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {start === null && !loadError && <CircularProgress />}

      {calc && start !== null && (
        <>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <Kpi
                label="Start (today)"
                value={money(start)}
                sub={state.excludeCfd ? "without the portfolios entered by hand" : `all books, ${currency}`}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Kpi
                label={`At ${state.targetDate}`}
                value={money(calc.atTarget.value)}
                sub={`band ${compact(calc.atTarget.low)} – ${compact(calc.atTarget.high)} (±${DEFAULT_BAND_PP} pp)`}
                color={calc.atTarget.value >= state.target ? themeColors.success : themeColors.clayText}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Kpi
                label="Monthly needed"
                value={calc.needMonthly === null ? "—" : money(Math.ceil(calc.needMonthly))}
                sub={`at ${state.annualRatePct}%/yr to reach ${compact(state.target)}`}
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Kpi
                label="Return needed"
                value={calc.needRate === null ? "out of reach" : `${calc.needRate.toFixed(2)}%/yr`}
                sub={`with ${money(state.monthly)}/month`}
              />
            </Grid>
          </Grid>

          <Card>
            <CardContent>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                Projected NAV vs target
              </Typography>
              <Typography variant="caption" sx={{ display: "block", color: themeColors.textMuted, mb: 1 }}>
                {calc.reach === null
                  ? "The expected path does not reach the target within the horizon."
                  : `Expected path reaches the target in ${addMonths(calc.reach)}${
                      calc.reachLow === null ? "; the low band does not." : `; low band in ${addMonths(calc.reachLow)}.`
                    }`}
              </Typography>
              <Box sx={{ height: 340 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                    <XAxis dataKey="label" tick={{ fill: axis, fontSize: 12 }} minTickGap={40} />
                    <YAxis tick={{ fill: axis, fontSize: 12 }} tickFormatter={(v: number) => compact(v)} width={70} />
                    <Tooltip
                      formatter={(v, name) =>
                        Array.isArray(v)
                          ? [`${compact(Number(v[0]))} – ${compact(Number(v[1]))}`, "Band"]
                          : [money(Number(v)), name === "value" ? "Expected" : "Paid in"]
                      }
                    />
                    <Area dataKey="band" stroke="none" fill={themeColors.sea} fillOpacity={0.15} isAnimationActive={false} />
                    <Line dataKey="value" stroke={themeColors.clay} strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line dataKey="contributed" stroke={axis} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                    <ReferenceLine y={state.target} stroke={themeColors.olive} strokeDasharray="6 3" label={{ value: "target", fill: axis, fontSize: 12, position: "insideTopLeft" }} />
                    <ReferenceLine x={addMonths(months)} stroke={themeColors.olive} strokeDasharray="2 4" />
                  </ComposedChart>
                </ResponsiveContainer>
              </Box>
              <Typography variant="caption" sx={{ display: "block", color: themeColors.textMuted, mt: 1 }}>
                Monthly compounding, contribution at each month end. Shaded = expected return ±{DEFAULT_BAND_PP} pp.
                Dashed grey = money paid in. Inputs are kept in this browser only.
              </Typography>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
