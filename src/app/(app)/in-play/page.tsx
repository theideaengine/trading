"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  Skeleton,
  ToggleButton,
  ToggleButtonGroup,
  Link as MuiLink,
  Select,
  MenuItem,
  IconButton,
  Tooltip,
} from "@mui/material";
import {
  Whatshot,
  TrendingUp,
  TrendingDown,
  ArrowDownward,
  ArrowUpward,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { safeLinkHref } from "@/lib/safeUrl";

interface Catalyst {
  symbol: string;
  assetClass: "stock" | "crypto";
  name: string;
  price: number;
  changePercent: number;
  dollarVolume: number;
  rvol: number | null;
  headline: string | null;
  link: string | null;
  publisher: string | null;
  ageMinutes: number | null;
  score: number;
}

const age = (m: number | null) => {
  if (m == null) return "";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
};
const compactUsd = (n: number) => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${n.toFixed(0)}`;
};

type SortKey = "score" | "change" | "volume" | "rvol" | "fresh";

// Each sort key maps a row to a number + the direction that "feels right" by
// default (biggest move / most volume first; newest news first).
const SORT_OPTIONS: {
  key: SortKey;
  label: string;
  value: (c: Catalyst) => number;
  defaultDir: "asc" | "desc";
}[] = [
  { key: "score", label: "Catalyst score", value: (c) => c.score, defaultDir: "desc" },
  { key: "change", label: "Change %", value: (c) => c.changePercent, defaultDir: "desc" },
  { key: "volume", label: "$ Volume", value: (c) => c.dollarVolume, defaultDir: "desc" },
  // rows without RVOL (most crypto) sink to the bottom either way.
  { key: "rvol", label: "RVOL", value: (c) => c.rvol ?? -Infinity, defaultDir: "desc" },
  // no-news rows sink when sorting by freshness (ageMinutes = +Infinity).
  { key: "fresh", label: "Freshness", value: (c) => c.ageMinutes ?? Infinity, defaultDir: "asc" },
];

export default function InPlayPage() {
  const router = useRouter();
  const [assetClass, setAssetClass] = useState<"all" | "stock" | "crypto">("stock");
  const [items, setItems] = useState<Catalyst[]>([]);
  const [loading, setLoading] = useState(true);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>("score");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // The "in play" universe is the top-by-score shortlist (set in load()); the
  // sort control only re-orders that shortlist for display.
  const sorted = useMemo(() => {
    const opt = SORT_OPTIONS.find((o) => o.key === sortBy) ?? SORT_OPTIONS[0];
    return [...items].sort((a, b) => {
      const diff = opt.value(a) - opt.value(b);
      return sortDir === "asc" ? diff : -diff;
    });
  }, [items, sortBy, sortDir]);

  const changeSort = (key: SortKey) => {
    setSortBy(key);
    setSortDir(SORT_OPTIONS.find((o) => o.key === key)?.defaultDir ?? "desc");
  };

  const load = useCallback(async (ac: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/catalysts?assetClass=${ac}`);
      const json = await res.json();
      if (json.success) {
        const cats: Catalyst[] = json.data.catalysts ?? [];
        // "In play" = the biggest, freshest moves. The catalyst score already
        // blends move size, dollar volume and news recency, so rank by it and
        // surface the headline / RVOL badges when present (crypto movers carry
        // neither, but a ±60% move is still very much in play).
        const inplay = [...cats].sort((a, b) => b.score - a.score).slice(0, 20);
        setItems(inplay);
        setGeneratedAt(json.data.generatedAt ?? null);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load(assetClass);
  }, [assetClass, load]);

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Whatshot sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Stocks in Play
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          The day&apos;s actionable names — moving on a fresh catalyst or abnormal
          volume. The short list to actually watch. Research, not advice.
        </Typography>
      </Box>

      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 2,
          mb: 3,
          flexWrap: "wrap",
        }}
      >
        <ToggleButtonGroup
          size="small"
          value={assetClass}
          exclusive
          onChange={(_, v) => v && setAssetClass(v)}
        >
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="stock">Stocks</ToggleButton>
          <ToggleButton value="crypto">Crypto</ToggleButton>
        </ToggleButtonGroup>

        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            Sort
          </Typography>
          <Select
            size="small"
            value={sortBy}
            onChange={(e) => changeSort(e.target.value as SortKey)}
            sx={{
              minWidth: 150,
              ".MuiSelect-select": { py: 0.5, fontSize: "0.85rem" },
            }}
          >
            {SORT_OPTIONS.map((o) => (
              <MenuItem key={o.key} value={o.key} sx={{ fontSize: "0.85rem" }}>
                {o.label}
              </MenuItem>
            ))}
          </Select>
          <Tooltip title={sortDir === "desc" ? "Descending" : "Ascending"}>
            <IconButton
              size="small"
              onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
              sx={{ color: themeColors.textSecondary }}
            >
              {sortDir === "desc" ? (
                <ArrowDownward fontSize="small" />
              ) : (
                <ArrowUpward fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
        </Box>

        {generatedAt && (
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            {items.length} in play ·{" "}
            {new Date(generatedAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Typography>
        )}
      </Box>

      {loading ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} variant="rounded" height={92} sx={{ borderRadius: "var(--card-radius)" }} />
          ))}
        </Box>
      ) : items.length === 0 ? (
        <Card>
          <CardContent sx={{ textAlign: "center", py: 5 }}>
            <Typography sx={{ color: themeColors.textMuted }}>
              No movers available right now — the market data feed returned
              nothing for this asset class. Try again shortly.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {sorted.map((c) => {
            const up = c.changePercent >= 0;
            return (
              <Card key={`${c.assetClass}-${c.symbol}`}>
                <CardContent>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      flexWrap: "wrap",
                    }}
                  >
                    <Typography
                      onClick={() =>
                        c.assetClass === "stock" &&
                        router.push(`/stock/${c.symbol}`)
                      }
                      sx={{
                        fontWeight: 600,
                        fontSize: "1.1rem",
                        color: themeColors.clay,
                        cursor: c.assetClass === "stock" ? "pointer" : "default",
                      }}
                    >
                      {c.symbol}
                    </Typography>
                    <Typography sx={{ fontWeight: 600 }}>
                      ${c.price < 1 ? c.price.toFixed(4) : c.price.toFixed(2)}
                    </Typography>
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 0.25,
                        color: up ? themeColors.success : themeColors.error,
                        fontWeight: 600,
                      }}
                    >
                      {up ? (
                        <TrendingUp sx={{ fontSize: 16 }} />
                      ) : (
                        <TrendingDown sx={{ fontSize: 16 }} />
                      )}
                      {up ? "+" : ""}
                      {c.changePercent.toFixed(2)}%
                    </Box>
                    <Box sx={{ flexGrow: 1 }} />
                    {c.rvol != null && (
                      <Chip
                        label={`RVOL ${c.rvol.toFixed(1)}×`}
                        size="small"
                        sx={{
                          fontWeight: 600,
                          bgcolor:
                            c.rvol >= 2
                              ? "rgba(255, 138, 102,0.12)"
                              : "var(--raised)",
                          color:
                            c.rvol >= 2 ? themeColors.clay : themeColors.textSecondary,
                        }}
                      />
                    )}
                    <Chip
                      label={compactUsd(c.dollarVolume)}
                      size="small"
                      sx={{ bgcolor: "var(--raised)", color: themeColors.textSecondary }}
                    />
                  </Box>
                  {c.headline && (
                    <Box sx={{ mt: 1.25 }}>
                      <MuiLink
                        href={safeLinkHref(c.link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        underline="hover"
                        sx={{ color: themeColors.sea, fontWeight: 600 }}
                      >
                        {c.headline}
                      </MuiLink>
                      <Typography
                        variant="caption"
                        sx={{ color: themeColors.textMuted, display: "block" }}
                      >
                        {c.publisher ?? "news"} · {age(c.ageMinutes)}
                      </Typography>
                    </Box>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </Box>
      )}
    </>
  );
}
