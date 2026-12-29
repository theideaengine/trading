"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Tooltip,
  Alert as MuiAlert,
} from "@mui/material";
import { TrendingUp, TrendingDown, ShowChart } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

interface RsRow {
  ticker: string;
  name: string;
  price: number;
  currency?: string;
  sector: string;
  ret1m: number | null;
  ret3m: number | null;
  ret6m: number | null;
  ret12m: number | null;
  rsScore: number;
  rsRank: number;
  vsSpy3m: number | null;
  vsSector3m: number | null;
  rsLineRising: boolean;
}

const SOURCES = [
  { value: "market", label: "Market (first 50)" },
  { value: "watchlist", label: "Watchlists" },
  { value: "portfolio", label: "Portfolio" },
  { value: "all", label: "All" },
] as const;

type SortKey = "rsRank" | "ret1m" | "ret3m" | "ret6m" | "ret12m" | "vsSpy3m" | "vsSector3m";

const pctColor = (v: number | null) =>
  v == null ? themeColors.textMuted : v > 0 ? themeColors.success : v < 0 ? themeColors.error : themeColors.textSecondary;

const rankColor = (r: number) =>
  r >= 80 ? themeColors.success : r <= 20 ? themeColors.error : themeColors.textSecondary;

const fmtPct = (v: number | null) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;

export default function RelativeStrengthPage() {
  const router = useRouter();
  const [source, setSource] = useState<string>("market");
  const [rows, setRows] = useState<RsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("rsRank");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const load = useCallback(async (src: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/rs?source=${src}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data?.rows)) {
        setRows(json.data.rows);
      } else {
        setRows([]);
        if (!json.success) setError(json.error || "Failed to load");
      }
    } catch {
      setError("Could not reach the server");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load(source);
  }, [source, load]);

  const sorted = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = a[sortKey] ?? -Infinity;
      const bv = b[sortKey] ?? -Infinity;
      return ((av as number) - (bv as number)) * dir;
    });
  }, [rows, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const head = (key: SortKey, label: string) => (
    <TableCell align="right" sortDirection={sortKey === key ? sortDir : false} sx={{ color: themeColors.textMuted }}>
      <TableSortLabel active={sortKey === key} direction={sortKey === key ? sortDir : "desc"} onClick={() => toggleSort(key)}>
        {label}
      </TableSortLabel>
    </TableCell>
  );

  return (
    <>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", mb: 3, flexWrap: "wrap", gap: 2 }}>
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 600, fontFamily: "var(--font-display)", color: "var(--ink)", display: "flex", alignItems: "center", gap: 1 }}>
            <ShowChart sx={{ color: themeColors.gold }} /> Relative strength
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            IBD-style RS rank (1-99) + outperformance vs SPY and sector. Leaders lead — buy strength, not laggards. Research only.
          </Typography>
        </Box>
        <ToggleButtonGroup
          value={source}
          exclusive
          size="small"
          onChange={(_, v) => v && setSource(v)}
          sx={{ "& .Mui-selected": { color: `${themeColors.gold} !important`, backgroundColor: "rgba(255, 138, 102,0.12) !important" } }}
        >
          {SOURCES.map((s) => (
            <ToggleButton key={s.value} value={s.value} sx={{ textTransform: "none", color: themeColors.textSecondary }}>
              {s.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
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
      ) : (
        <Card>
          <CardContent>
            <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}>
              {sorted.length} names · ranked within the set
            </Typography>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    {head("rsRank", "RS")}
                    <TableCell sx={{ color: themeColors.textMuted }}>Ticker</TableCell>
                    <TableCell align="right" sx={{ color: themeColors.textMuted }}>Price</TableCell>
                    {head("ret1m", "1M")}
                    {head("ret3m", "3M")}
                    {head("ret6m", "6M")}
                    {head("ret12m", "12M")}
                    {head("vsSpy3m", "vs SPY")}
                    {head("vsSector3m", "vs Sector")}
                    <TableCell align="center" sx={{ color: themeColors.textMuted }}>RS Line</TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>Sector</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sorted.map((r) => (
                    <TableRow
                      key={r.ticker}
                      hover
                      sx={{ cursor: "pointer", "&:hover": { backgroundColor: "rgba(255, 138, 102,0.05)" } }}
                      onClick={() => router.push(`/stock/${r.ticker}`)}
                    >
                      <TableCell align="right">
                        <Chip
                          label={r.rsRank}
                          size="small"
                          sx={{ fontWeight: 600, minWidth: 38, backgroundColor: "rgba(180, 214, 240,0.05)", color: rankColor(r.rsRank) }}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography sx={{ fontWeight: 600, color: themeColors.gold }}>{r.ticker}</Typography>
                        <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {r.name}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">{formatPrice(r.price, r.currency)}</TableCell>
                      <TableCell align="right" sx={{ color: pctColor(r.ret1m) }}>{fmtPct(r.ret1m)}</TableCell>
                      <TableCell align="right" sx={{ color: pctColor(r.ret3m) }}>{fmtPct(r.ret3m)}</TableCell>
                      <TableCell align="right" sx={{ color: pctColor(r.ret6m) }}>{fmtPct(r.ret6m)}</TableCell>
                      <TableCell align="right" sx={{ color: pctColor(r.ret12m) }}>{fmtPct(r.ret12m)}</TableCell>
                      <TableCell align="right" sx={{ color: pctColor(r.vsSpy3m), fontWeight: 600 }}>{fmtPct(r.vsSpy3m)}</TableCell>
                      <TableCell align="right" sx={{ color: pctColor(r.vsSector3m) }}>{fmtPct(r.vsSector3m)}</TableCell>
                      <TableCell align="center">
                        <Tooltip title={r.rsLineRising ? "RS line rising — outperforming SPY" : "RS line falling — lagging SPY"}>
                          {r.rsLineRising ? (
                            <TrendingUp sx={{ fontSize: 18, color: themeColors.success }} />
                          ) : (
                            <TrendingDown sx={{ fontSize: 18, color: themeColors.error }} />
                          )}
                        </Tooltip>
                      </TableCell>
                      <TableCell sx={{ color: themeColors.textSecondary, fontSize: "0.75rem" }}>{r.sector}</TableCell>
                    </TableRow>
                  ))}
                  {sorted.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={11} sx={{ textAlign: "center", py: 4, color: themeColors.textMuted }}>
                        No data for this source.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      )}
    </>
  );
}
