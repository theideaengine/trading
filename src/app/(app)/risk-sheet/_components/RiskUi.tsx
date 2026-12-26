"use client";

/** Shared building blocks for the decision views (/risk-sheet, /stress,
 * /exposure, /events): answer line, book toggle, status line with refresh,
 * backfill progress, ‹ › pager, proxy tag. warm paper tokens only. */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Box,
  Button,
  LinearProgress,
  Tooltip,
  Typography,
  IconButton,
} from "@mui/material";
import { ChevronLeft, ChevronRight, Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { PendingPayload, RefreshStatus, DataState } from "@/lib/services/risk/types";
import { ageDays, dayMonthYear } from "@/lib/services/risk/format";

export type BookKind = "actual";

/* ------------------------------------------------------------------ */
/* Data hook: GET a risk endpoint, poll while it answers `pending`.    */
/* ------------------------------------------------------------------ */

export interface Envelope<T> {
  ready: T | null;
  pending: PendingPayload | null;
  data: DataState | null;
  refresh: RefreshStatus | null;
}

export function useRiskData<T>(url: string, key: "sheet" | "stress" | "exposure" | "events") {
  const [state, setState] = useState<Envelope<T>>({ ready: null, pending: null, data: null, refresh: null });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    let stopped = false;
    const run = async () => {
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
        const json = await res.json();
        if (stopped) return;
        if (!res.ok || !json?.success) {
          setError(json?.error ?? `Request failed (${res.status})`);
          setLoading(false);
          return;
        }
        const d = json.data;
        setError(null);
        if (d?.pending) {
          setState((s) => ({ ...s, pending: d as PendingPayload, refresh: d.refresh ?? null, data: d.data ?? null }));
          setLoading(false);
          if (d.reason === "backfilling") timer.current = setTimeout(run, 2500);
          return;
        }
        setState({ ready: d[key] as T, pending: null, data: d.data ?? null, refresh: d.refresh ?? null });
        setLoading(false);
        // A background refresh is still running: poll gently so the page picks up fresh numbers.
        if (d.refresh?.state === "running") timer.current = setTimeout(run, 5000);
      } catch (e) {
        if (stopped || (e instanceof DOMException && e.name === "AbortError")) return;
        setError("Network error — the numbers could not be loaded.");
        setLoading(false);
      }
    };
    setLoading(true);
    run();
    return () => {
      stopped = true;
      ctrl.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [url, key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, error, loading, reload };
}

/** POST /api/risk/refresh then reload the view. */
export function useRefresh(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const start = useCallback(
    async (force = false) => {
      setBusy(true);
      setMsg(null);
      try {
        const res = await fetch("/api/risk/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) setMsg(json?.error ?? "Refresh could not start");
      } catch {
        setMsg("Refresh could not start");
      } finally {
        setBusy(false);
        reload();
      }
    },
    [reload],
  );
  return { busy, msg, start };
}

/* ------------------------------------------------------------------ */
/* Layout pieces                                                       */
/* ------------------------------------------------------------------ */

export function RiskPage({ children }: { children: ReactNode }) {
  return <Box sx={{ p: 0, minHeight: "100vh" }}>{children}</Box>;
}

export function PageTitle({ icon, title, right }: { icon: ReactNode; title: string; right?: ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1.5, flexWrap: "wrap" }}>
      <Box sx={{ color: themeColors.clay, display: "flex" }} aria-hidden>
        {icon}
      </Box>
      <Typography
        component="h1"
        variant="h4"
        sx={{
          fontFamily: "var(--font-display)",
          fontWeight: 600,
          color: "var(--ink)",

        }}
      >
        {title}
      </Typography>
      <Box sx={{ ml: "auto" }}>{right}</Box>
    </Box>
  );
}

/** The one factual answer at the top of every view. */
export function AnswerLine({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <Box
      role="status"
      aria-live="polite"
      aria-busy={busy || undefined}
      sx={{
        background: themeColors.paper,
        border: `1px solid ${themeColors.line}`,
        borderLeftWidth: 4,
        borderLeftColor: themeColors.clay,
        borderRadius: "var(--card-radius)",
        px: { xs: 1.5, md: 2.25 },
        py: 1.5,
        mb: 1,
      }}
    >
      <Typography
        component="p"
        sx={{
          fontSize: { xs: "1rem", md: "1.2rem" },
          fontWeight: 650,
          lineHeight: 1.45,
          color: themeColors.textPrimary,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {children}
      </Typography>
    </Box>
  );
}

/** Muted one-liner under the answer: as-of dates + refresh control. */
export function StatusLine({
  items,
  refresh,
  onRefresh,
  busy,
  msg,
}: {
  items: (string | null | false | undefined)[];
  refresh: RefreshStatus | null;
  onRefresh: () => void;
  busy: boolean;
  msg?: string | null;
}) {
  const running = refresh?.state === "running";
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 2 }}>
      <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
        {items.filter(Boolean).join(" · ")}
      </Typography>
      <Button
        size="small"
        variant="text"
        startIcon={<Refresh fontSize="small" />}
        onClick={onRefresh}
        disabled={busy || running}
        sx={{ minHeight: 28, py: 0, color: themeColors.sea }}
      >
        {running ? `Refreshing ${refresh!.done}/${refresh!.total}` : "Refresh data"}
      </Button>
      {msg && (
        <Typography variant="caption" sx={{ color: themeColors.error }} role="alert">
          {msg}
        </Typography>
      )}
    </Box>
  );
}

export function PendingPanel({ pending }: { pending: PendingPayload }) {
  if (pending.reason === "no_book") {
    return (
      <AnswerLine>
        No book to analyse yet — add positions under Portfolio first.
      </AnswerLine>
    );
  }
  const r = pending.refresh;
  const value = r.total > 0 ? (r.done / r.total) * 100 : 0;
  return (
    <Box>
      <AnswerLine busy>
        Backfilling price history for this book — {r.done} of {r.total || "…"} done. The numbers appear as soon as
        every line has data.
      </AnswerLine>
      <Box sx={{ px: 0.5, mb: 2 }}>
        <LinearProgress
          variant={r.total > 0 ? "determinate" : "indeterminate"}
          value={value}
          aria-label="Backfill progress"
          sx={{ height: 6, borderRadius: 3, mb: 0.75 }}
        />
        <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
          {r.current ? `Now: ${r.current}` : "Starting…"}
          {pending.data?.missing?.length ? ` · waiting for ${pending.data.missing.length} symbols` : ""}
          {r.failures.length ? ` · ${r.failures.length} failed (shown on the sheet)` : ""}
        </Typography>
      </Box>
    </Box>
  );
}

/** Inline marker for a number computed on the sleeve proxy. */
export function ProxyTag({ title }: { title: string }) {
  return (
    <Tooltip title={title}>
      <Box
        component="span"
        tabIndex={0}
        aria-label={`proxy: ${title}`}
        sx={{
          ml: 0.5,
          px: 0.5,
          py: "1px",
          borderRadius: "4px",
          fontSize: "0.8125rem",
          fontWeight: 600,
          color: themeColors.sea,
          background: "rgba(108, 201, 218,0.12)",
          verticalAlign: "middle",
          cursor: "help",
          whiteSpace: "nowrap",
        }}
      >
        proxy
      </Box>
    </Tooltip>
  );
}

/** ‹ label (i / n) › — also ←/→ on the keyboard when focus is not in a field. */
export function Pager({
  index,
  count,
  label,
  onChange,
  what = "sleeve",
}: {
  index: number;
  count: number;
  label: string;
  onChange: (i: number) => void;
  what?: string;
}) {
  const go = useCallback((i: number) => onChange((i + count) % count), [count, onChange]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft") go(index - 1);
      if (e.key === "ArrowRight") go(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
      <IconButton size="small" onClick={() => go(index - 1)} aria-label={`Previous ${what}`} disabled={count < 2}>
        <ChevronLeft />
      </IconButton>
      <Typography
        variant="subtitle1"
        component="h2"
        aria-live="polite"
        sx={{ fontWeight: 600, minWidth: { xs: 140, md: 220 }, textAlign: "center" }}
      >
        {label}{" "}
        <Typography component="span" variant="caption" sx={{ color: themeColors.textMuted }}>
          ({index + 1} / {count})
        </Typography>
      </Typography>
      <IconButton size="small" onClick={() => go(index + 1)} aria-label={`Next ${what}`} disabled={count < 2}>
        <ChevronRight />
      </IconButton>
    </Box>
  );
}

export function Section({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <Box
      component="section"
      sx={{
        background: themeColors.paper,
        border: `1px solid ${themeColors.line}`,
        borderRadius: "var(--card-radius)",
        p: "var(--card-pad-y) var(--card-pad-x)",
        mb: 2,
      }}
    >
      {(title || right) && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
          {title && (
            <Typography component="h2" variant="h6" sx={{ fontWeight: 600 }}>
              {title}
            </Typography>
          )}
          <Box sx={{ ml: "auto" }}>{right}</Box>
        </Box>
      )}
      {children}
    </Box>
  );
}

/** Colour for a signed money/percent value. */
export function tone(n: number | null | undefined): string | undefined {
  if (n == null || !Number.isFinite(n) || Math.abs(n) < 1e-9) return undefined;
  return n < 0 ? themeColors.error : themeColors.success;
}

/** Table-cell sx presets. */
export const headSx = {
  color: themeColors.textMuted,
  fontSize: "0.8125rem",
  fontWeight: 600,
  whiteSpace: "nowrap" as const,
  background: themeColors.sand,
  py: 0.75,
  px: 1,
  lineHeight: 1.2,
  verticalAlign: "bottom" as const,
};

export const cellSx = { py: 0.6, px: 1, fontSize: "0.82rem", whiteSpace: "nowrap" as const, fontVariantNumeric: "tabular-nums" };

export const subtotalSx = { ...cellSx, fontWeight: 600, background: themeColors.sand, borderTop: `1px solid ${themeColors.line}` };

export const totalSx = {
  ...cellSx,
  fontWeight: 600,
  background: themeColors.sand,
  borderTop: `2px solid ${themeColors.textMuted}`,
};

export function Notes({ items, title = "Data notes" }: { items: string[]; title?: string }) {
  if (!items.length) return null;
  return (
    <Box sx={{ px: 0.5, mt: 1 }}>
      <Typography variant="caption" sx={{ fontWeight: 600, color: themeColors.textSecondary, display: "block" }}>
        {title}
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
        {items.map((t) => (
          <Typography key={t} component="li" variant="caption" sx={{ color: themeColors.textMuted, display: "list-item" }}>
            {t}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}

export function FactsOnly() {
  return (
    <Typography variant="caption" component="p" sx={{ color: themeColors.textMuted, px: 0.5, mt: 1 }}>
      Facts and levels computed from price history. Not a recommendation — past episodes are not forecasts.
    </Typography>
  );
}

/** "Prices to 18 Sep 2026" + age warning for the mirrors. */
export function asOfItems(opts: {
  pricesAsOf: string | null;
  bookAsOf: string;
  extra?: (string | null)[];
}): string[] {
  const out: string[] = [];
  if (opts.pricesAsOf) out.push(`Prices to ${dayMonthYear(opts.pricesAsOf)}`);
  const age = ageDays(opts.bookAsOf);
  out.push(`broker mirrors last edited ${dayMonthYear(opts.bookAsOf.slice(0, 10))}${age != null ? ` (${age} days old)` : ""}`);
  for (const e of opts.extra ?? []) if (e) out.push(e);
  return out;
}

/** Sticky-column helper: left offsets for the first N columns of a wide table. */
export function sticky(left: number, width: number, zIndex = 2) {
  return {
    position: "sticky" as const,
    left,
    minWidth: width,
    maxWidth: width,
    width,
    zIndex,
    background: themeColors.paper,
  };
}
