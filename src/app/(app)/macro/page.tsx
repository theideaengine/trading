"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  CircularProgress,
  Chip,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Public } from "@mui/icons-material";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { themeColors } from "@/lib/theme-constants";

interface SeriesObservation {
  date: string;
  value: number | null;
}
interface NormalizedSeries {
  id: string;
  title: string;
  source: string;
  unit?: string;
  frequency?: string;
  observations: SeriesObservation[];
}

// Curated default macro series. FRED entries need FRED_API_KEY; World Bank
// entries are keyless and always render.
const DEFAULT_SERIES: Array<{ label: string; url: string }> = [
  { label: "Fed Funds Rate", url: "/api/economic/fred/FEDFUNDS" },
  { label: "CPI (Index)", url: "/api/economic/fred/CPIAUCSL" },
  { label: "Unemployment Rate", url: "/api/economic/fred/UNRATE" },
  { label: "10Y Treasury Yield", url: "/api/economic/fred/DGS10" },
  {
    label: "US GDP (current $)",
    url: "/api/economic/worldbank/US/NY.GDP.MKTP.CD",
  },
  {
    label: "US Inflation (annual %)",
    url: "/api/economic/worldbank/US/FP.CPI.TOTL.ZG",
  },
];

function MacroCard({ label, url }: { label: string; url: string }) {
  const [series, setSeries] = useState<NormalizedSeries | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(url);
      const json = await res.json();
      if (json.success) {
        setSeries(json.data);
      } else {
        setError(json.error || "Failed to load");
      }
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep the last ~120 observations with a numeric value for a clean chart.
  const data = (series?.observations ?? [])
    .filter((o) => o.value !== null)
    .slice(-120)
    .map((o) => ({ date: o.date, value: o.value as number }));

  return (
    <Card>
      <CardContent>
        <Typography sx={{ color: themeColors.gold, fontWeight: 600 }}>
          {label}
        </Typography>
        <Typography
          variant="caption"
          sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}
        >
          {series ? `${series.source}${series.unit ? ` · ${series.unit}` : ""}` : " "}
        </Typography>
        <Box sx={{ height: 220 }}>
          {loading ? (
            <Box
              sx={{
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CircularProgress size={28} sx={{ color: themeColors.gold }} />
            </Box>
          ) : error ? (
            <Box
              sx={{
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Typography
                variant="body2"
                sx={{ color: themeColors.textMuted, textAlign: "center", px: 2 }}
              >
                {error}
              </Typography>
            </Box>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(180, 214, 240,0.08)"
                />
                <XAxis
                  dataKey="date"
                  tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                  minTickGap={40}
                />
                <YAxis
                  tick={{ fill: themeColors.textMuted, fontSize: 12 }}
                  width={50}
                  domain={["auto", "auto"]}
                  tickFormatter={(v: number) =>
                    Intl.NumberFormat("en-US", {
                      notation: "compact",
                      maximumFractionDigits: 1,
                    }).format(v)
                  }
                />
                <Tooltip
                  contentStyle={{
                    background: themeColors.navyLight,
                    border: "1px solid rgba(255, 138, 102,0.3)",
                    borderRadius: 8,
                    color: themeColors.textPrimary,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={themeColors.gold}
                  dot={false}
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Box>
      </CardContent>
    </Card>
  );
}

export default function MacroPage() {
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
            Economy
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Economic indicators from FRED &amp; World Bank
        </Typography>
        <Chip
          label="FRED series need FRED_API_KEY · World Bank is keyless"
          size="small"
          variant="outlined"
          sx={{ mt: 1, color: themeColors.textMuted, fontSize: "0.75rem" }}
        />
      </Box>

      <Grid container spacing={2}>
        {DEFAULT_SERIES.map((s) => (
          <Grid key={s.url} size={{ xs: 12, md: 6 }}>
            <MacroCard label={s.label} url={s.url} />
          </Grid>
        ))}
      </Grid>
    </>
  );
}
