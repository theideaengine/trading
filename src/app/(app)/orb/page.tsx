"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Typography,
  Button,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

type ORBState = "up" | "down" | "inside" | "forming";

interface ORBRow {
  base: string;
  rawSymbol: string;
  name: string;
  price: number;
  changePercent: number;
  orHigh: number | null;
  orLow: number | null;
  state: ORBState;
  distancePct: number | null;
  rvol: number | null;
  quoteVolume: number;
  todayVolume: number;
}

const STATE_LABEL: Record<ORBState, string> = {
  up: "Breakout ▲",
  down: "Breakdown ▼",
  inside: "Inside",
  forming: "Forming",
};
const stateColor = (s: ORBState) =>
  s === "up"
    ? themeColors.success
    : s === "down"
      ? themeColors.error
      : themeColors.textMuted;

const fmtPrice = (n: number) => (n >= 1 ? n.toFixed(2) : n.toPrecision(4));
const fmtPct = (v: number | null) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
const fmtRvol = (v: number | null) => (v == null ? "—" : `${v.toFixed(2)}×`);

const HEADS = [
  "Symbol",
  "Price",
  "From open %",
  "OR High",
  "OR Low",
  "State",
  "Dist",
  "RVOL",
  "$ Vol",
];

type Asset = "stock" | "crypto";

export default function OrbScannerPage() {
  const [rows, setRows] = useState<ORBRow[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [asset, setAsset] = useState<Asset>("stock");
  const [stockSource, setStockSource] = useState<"market" | "watchlist">("market");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const url =
        asset === "crypto"
          ? "/api/crypto/orb?limit=40"
          : `/api/stock/orb?source=${stockSource}`;
      const res = await fetch(url);
      const json = await res.json();
      if (json.success && Array.isArray(json.data?.rows)) {
        setRows(json.data.rows);
        setGeneratedAt(json.data.generatedAt ?? null);
        setError(null);
      } else if (!json.success) {
        setError(json.error || "Failed to load");
      }
    } catch {
      setError("Could not reach the server");
    }
    setLoading(false);
  }, [asset, stockSource]);

  useEffect(() => {
    let on = true;
    setRows([]);
    load();
    const id = setInterval(() => {
      if (on) load();
    }, 60000);
    return () => {
      on = false;
      clearInterval(id);
    };
  }, [load]);

  return (
    <>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          mb: 0.5,
          flexWrap: "wrap",
          gap: 1,
        }}
      >
        <Typography
          variant="h4"
          sx={{
            fontFamily: "var(--font-display)",
            fontWeight: 600,
            color: themeColors.ink,
          }}
        >
          Opening range
        </Typography>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <ToggleButtonGroup
            value={asset}
            exclusive
            size="small"
            onChange={(_, v) => v && setAsset(v)}
          >
            <ToggleButton value="stock">Stocks</ToggleButton>
            <ToggleButton value="crypto">Crypto</ToggleButton>
          </ToggleButtonGroup>
          {asset === "stock" && (
            <ToggleButtonGroup
              value={stockSource}
              exclusive
              size="small"
              onChange={(_, v) => v && setStockSource(v)}
            >
              <ToggleButton value="market">Market</ToggleButton>
              <ToggleButton value="watchlist">Watchlist</ToggleButton>
            </ToggleButtonGroup>
          )}
          <Button
            onClick={load}
            startIcon={<Refresh />}
            size="small"
            variant="outlined"
            sx={{ color: themeColors.clay, borderColor: themeColors.clay }}
          >
            Refresh
          </Button>
        </Box>
      </Box>
      <Typography sx={{ color: themeColors.textMuted, mb: 2 }}>
        {asset === "crypto"
          ? "Opening-range breakouts (first 30 min of the UTC day) on the top-40 crypto pairs by liquidity, ranked with intraday relative volume."
          : `Opening-range breakouts (first 30 min of the US session, 9:30 ET) on ${stockSource === "watchlist" ? "your watchlist names" : "the liquid US universe"}, ranked with intraday relative volume. Free Yahoo data is ~15-min delayed; most useful during US hours (16:30 your time). Research only.`}
        {generatedAt && (
          <> · updated {new Date(generatedAt).toLocaleTimeString("en-GB")}</>
        )}
      </Typography>

      {loading && rows.length === 0 ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress />
        </Box>
      ) : error && rows.length === 0 ? (
        <Typography sx={{ color: themeColors.error }}>{error}</Typography>
      ) : rows.length === 0 ? (
        <Typography sx={{ color: themeColors.textMuted }}>
          No results.
        </Typography>
      ) : (
        <TableContainer
          component={Paper}
          sx={{
            border: `1px solid ${themeColors.line}`,
            boxShadow: "none",
            borderRadius: "var(--card-radius)",
          }}
        >
          <Table size="small">
            <TableHead>
              <TableRow>
                {HEADS.map((h, i) => (
                  <TableCell
                    key={h}
                    align={i === 0 ? "left" : "right"}
                    sx={{ color: themeColors.textMuted, fontWeight: 600 }}
                  >
                    {h}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.rawSymbol} hover>
                  <TableCell>
                    <Typography
                      component="span"
                      sx={{ fontWeight: 600, color: themeColors.clay }}
                    >
                      {r.base}
                    </Typography>
                    {r.name !== r.base && (
                      <Typography
                        component="span"
                        sx={{
                          ml: 1,
                          fontSize: "0.75rem",
                          color: themeColors.textMuted,
                        }}
                      >
                        {r.name}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">${fmtPrice(r.price)}</TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      color:
                        r.changePercent >= 0
                          ? themeColors.success
                          : themeColors.error,
                    }}
                  >
                    {fmtPct(r.changePercent)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    {r.orHigh != null ? fmtPrice(r.orHigh) : "—"}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    {r.orLow != null ? fmtPrice(r.orLow) : "—"}
                  </TableCell>
                  <TableCell align="right">
                    <Chip
                      label={STATE_LABEL[r.state]}
                      size="small"
                      sx={{
                        fontWeight: 600,
                        color: stateColor(r.state),
                        bgcolor: "transparent",
                        border: `1px solid ${stateColor(r.state)}`,
                      }}
                    />
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      color:
                        r.distancePct == null
                          ? themeColors.textMuted
                          : r.distancePct >= 0
                            ? themeColors.success
                            : themeColors.error,
                    }}
                  >
                    {fmtPct(r.distancePct)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontWeight: 600,
                      color:
                        (r.rvol ?? 0) >= 1.5
                          ? themeColors.clay
                          : themeColors.textSecondary,
                    }}
                  >
                    {fmtRvol(r.rvol)}
                  </TableCell>
                  <TableCell align="right" sx={{ color: themeColors.textMuted }}>
                    ${(r.quoteVolume / 1e6).toFixed(1)}M
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}
