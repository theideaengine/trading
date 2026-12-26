"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Chip,
  CircularProgress,
  InputAdornment,
  Tooltip,
} from "@mui/material";
import { FilterList, RestartAlt, Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

interface ScreenerRow {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  marketCap: number;
  peRatio: number | null;
  dividendYield: number | null;
  week52High: number | null;
  week52Low: number | null;
  week52Position: number | null;
  volume: number;
  sector: string;
  exchange: string;
}

type SortKey =
  | "symbol"
  | "price"
  | "changePercent"
  | "marketCap"
  | "peRatio"
  | "dividendYield"
  | "week52Position"
  | "volume";

function fmtMarketCap(cap: number): string {
  if (cap >= 1e12) return `$${(cap / 1e12).toFixed(2)}T`;
  if (cap >= 1e9) return `$${(cap / 1e9).toFixed(1)}B`;
  if (cap >= 1e6) return `$${(cap / 1e6).toFixed(0)}M`;
  return cap > 0 ? `$${cap.toLocaleString()}` : "—";
}
function fmtVol(v: number): string {
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return `${v}`;
}
function changeColor(c: number): string {
  if (c > 0) return themeColors.success;
  if (c < 0) return themeColors.error;
  return themeColors.textSecondary;
}

const num = (s: string): number | null => {
  if (!s.trim()) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
};

export default function ScreenerPage() {
  const router = useRouter();
  const [rows, setRows] = useState<ScreenerRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [sector, setSector] = useState("");
  const [minMktCapB, setMinMktCapB] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxPe, setMaxPe] = useState("");
  const [minDivYield, setMinDivYield] = useState("");
  const [minVolM, setMinVolM] = useState("");

  // Sort
  const [sortKey, setSortKey] = useState<SortKey>("marketCap");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/screener");
      const json = await res.json();
      if (json.success) setRows(json.data as ScreenerRow[]);
    } catch {
      /* silent */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sectors = useMemo(
    () => Array.from(new Set(rows.map((r) => r.sector))).sort(),
    [rows],
  );

  const filtered = useMemo(() => {
    const minCap = num(minMktCapB);
    const minP = num(minPrice);
    const maxP = num(maxPrice);
    const maxPE = num(maxPe);
    const minDiv = num(minDivYield);
    const minV = num(minVolM);

    const out = rows.filter((r) => {
      if (sector && r.sector !== sector) return false;
      if (minCap != null && r.marketCap < minCap * 1e9) return false;
      if (minP != null && r.price < minP) return false;
      if (maxP != null && r.price > maxP) return false;
      // Max P/E excludes names with no positive P/E (loss-making / ETFs).
      if (maxPE != null && (r.peRatio == null || r.peRatio > maxPE)) return false;
      if (minDiv != null && (r.dividendYield ?? 0) < minDiv) return false;
      if (minV != null && r.volume < minV * 1e6) return false;
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    const val = (r: ScreenerRow): number | string => {
      switch (sortKey) {
        case "symbol":
          return r.symbol;
        case "price":
          return r.price;
        case "changePercent":
          return r.changePercent;
        case "peRatio":
          return r.peRatio ?? (sortDir === "asc" ? Infinity : -Infinity);
        case "dividendYield":
          return r.dividendYield ?? -Infinity;
        case "week52Position":
          return r.week52Position ?? -Infinity;
        case "volume":
          return r.volume;
        case "marketCap":
        default:
          return r.marketCap;
      }
    };
    return [...out].sort((a, b) => {
      const av = val(a);
      const bv = val(b);
      if (typeof av === "string" && typeof bv === "string")
        return av.localeCompare(bv) * dir;
      return ((av as number) - (bv as number)) * dir;
    });
  }, [
    rows,
    sector,
    minMktCapB,
    minPrice,
    maxPrice,
    maxPe,
    minDivYield,
    minVolM,
    sortKey,
    sortDir,
  ]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      // text sorts read better ascending; numbers default high→low.
      setSortDir(key === "symbol" ? "asc" : "desc");
    }
  };

  const resetFilters = () => {
    setSector("");
    setMinMktCapB("");
    setMinPrice("");
    setMaxPrice("");
    setMaxPe("");
    setMinDivYield("");
    setMinVolM("");
  };

  const headCell = (key: SortKey, label: string, align: "left" | "right") => (
    <TableCell
      align={align}
      sortDirection={sortKey === key ? sortDir : false}
      sx={{ color: themeColors.textSecondary, fontWeight: 600 }}
    >
      <TableSortLabel
        active={sortKey === key}
        direction={sortKey === key ? sortDir : "desc"}
        onClick={() => toggleSort(key)}
      >
        {label}
      </TableSortLabel>
    </TableCell>
  );

  const filterField = (
    label: string,
    value: string,
    setter: (v: string) => void,
    adornment?: string,
    width = 130,
  ) => (
    <TextField
      size="small"
      label={label}
      value={value}
      onChange={(e) => setter(e.target.value.replace(/[^0-9.]/g, ""))}
      sx={{ width }}
      slotProps={
        adornment
          ? {
              input: {
                startAdornment: (
                  <InputAdornment position="start">{adornment}</InputAdornment>
                ),
              },
            }
          : undefined
      }
    />
  );

  return (
    <>
      <Box
        sx={{
          mb: 3,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 2,
        }}
      >
        <Box>
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              mb: 0.5,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Stock Screener
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Filter the curated liquid universe by fundamentals — price, market
            cap, P/E, yield, 52-week range &amp; volume. Free Yahoo data, research
            only.
          </Typography>
        </Box>
        <Button
          variant="outlined"
          size="small"
          onClick={load}
          disabled={loading}
          startIcon={loading ? <CircularProgress size={14} /> : <Refresh />}
        >
          Refresh
        </Button>
      </Box>

      {/* Filters */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center" }}>
            <FilterList sx={{ color: themeColors.gold }} />
            <FormControl size="small" sx={{ minWidth: 170 }}>
              <InputLabel>Sector</InputLabel>
              <Select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                label="Sector"
              >
                <MenuItem value="">All sectors</MenuItem>
                {sectors.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {filterField("Min mkt cap", minMktCapB, setMinMktCapB, "$B", 120)}
            {filterField("Min price", minPrice, setMinPrice, "$", 110)}
            {filterField("Max price", maxPrice, setMaxPrice, "$", 110)}
            {filterField("Max P/E", maxPe, setMaxPe, undefined, 100)}
            {filterField("Min div %", minDivYield, setMinDivYield, undefined, 100)}
            {filterField("Min vol", minVolM, setMinVolM, "M", 100)}
            <Tooltip title="Clear all filters">
              <Button
                variant="text"
                size="small"
                onClick={resetFilters}
                startIcon={<RestartAlt />}
                sx={{ color: themeColors.textSecondary }}
              >
                Reset
              </Button>
            </Tooltip>
          </Box>
        </CardContent>
      </Card>

      {/* Results */}
      <Card>
        <CardContent sx={{ pb: 1 }}>
          <Typography
            variant="caption"
            sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}
          >
            {loading
              ? "Loading universe…"
              : `${filtered.length} of ${rows.length} names`}
          </Typography>
          <TableContainer>
            {loading ? (
              <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
                <CircularProgress sx={{ color: themeColors.gold }} />
              </Box>
            ) : (
              <Table size="small">
                <TableHead>
                  <TableRow>
                    {headCell("symbol", "Ticker", "left")}
                    <TableCell sx={{ color: themeColors.textSecondary, fontWeight: 600 }}>
                      Company
                    </TableCell>
                    {headCell("price", "Price", "right")}
                    {headCell("changePercent", "Change", "right")}
                    {headCell("marketCap", "Mkt Cap", "right")}
                    {headCell("peRatio", "P/E", "right")}
                    {headCell("dividendYield", "Div Yield", "right")}
                    {headCell("week52Position", "52w Range", "right")}
                    {headCell("volume", "Volume", "right")}
                    <TableCell sx={{ color: themeColors.textSecondary, fontWeight: 600 }}>
                      Sector
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filtered.map((r) => (
                    <TableRow
                      key={r.symbol}
                      hover
                      sx={{
                        cursor: "pointer",
                        "&:hover": { backgroundColor: "rgba(255, 138, 102, 0.05)" },
                      }}
                      onClick={() => router.push(`/stock/${r.symbol}`)}
                    >
                      <TableCell>
                        <Typography sx={{ fontWeight: 600, color: themeColors.gold }}>
                          {r.symbol}
                        </Typography>
                      </TableCell>
                      <TableCell
                        sx={{
                          maxWidth: 180,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: themeColors.textSecondary,
                        }}
                      >
                        {r.name}
                      </TableCell>
                      <TableCell align="right">${r.price.toFixed(2)}</TableCell>
                      <TableCell align="right">
                        <Typography
                          component="span"
                          sx={{ fontWeight: 600, color: changeColor(r.changePercent) }}
                        >
                          {r.changePercent > 0 ? "+" : ""}
                          {r.changePercent.toFixed(2)}%
                        </Typography>
                      </TableCell>
                      <TableCell align="right">{fmtMarketCap(r.marketCap)}</TableCell>
                      <TableCell align="right">
                        {r.peRatio != null ? r.peRatio.toFixed(1) : "—"}
                      </TableCell>
                      <TableCell align="right">
                        {r.dividendYield != null && r.dividendYield > 0
                          ? `${r.dividendYield.toFixed(2)}%`
                          : "—"}
                      </TableCell>
                      <TableCell align="right">
                        {r.week52Position != null ? (
                          <Tooltip
                            title={`$${r.week52Low?.toFixed(2)} – $${r.week52High?.toFixed(2)}`}
                          >
                            <span>{r.week52Position.toFixed(0)}%</span>
                          </Tooltip>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ color: themeColors.textSecondary }}>
                        {fmtVol(r.volume)}
                      </TableCell>
                      <TableCell>
                        {r.sector && r.sector !== "—" && (
                          <Chip
                            label={r.sector}
                            size="small"
                            sx={{
                              fontSize: "0.75rem",
                              backgroundColor: "rgba(180, 214, 240,0.06)",
                              color: themeColors.textSecondary,
                            }}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filtered.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={10}
                        sx={{ textAlign: "center", py: 4, color: themeColors.textMuted }}
                      >
                        No names match these filters. Try widening them or hit Reset.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            )}
          </TableContainer>
        </CardContent>
      </Card>
    </>
  );
}
