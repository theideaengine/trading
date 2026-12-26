"use client";

/* Pass/fail card for the portfolio rule checklist (GET /api/portfolio/rules).
 * Information only — a failed rule reads "outside your limit". */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  IconButton,
  LinearProgress,
  Tooltip,
  Typography,
} from "@mui/material";
import { CheckCircleOutlined, ErrorOutlined, HelpOutlined, Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatCurrency } from "@/lib/formatCurrency";

interface RuleRow {
  id: string;
  label: string;
  actualPct: number | null;
  limitPct: number;
  kind: "max" | "min";
  pass: boolean | null;
  detail: string;
}

interface RulesData {
  currency: string;
  nav: number;
  rules: RuleRow[];
  passed: number;
  failed: number;
  notMeasured: number;
  excluded: string[];
  thresholdsSource: "custom" | "generic";
  avgNavDays: number;
}

const fmtPct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

export default function RulesChecklist({ reloadKey = 0 }: { reloadKey?: number }) {
  const [data, setData] = useState<RulesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/portfolio/rules");
      const json = await res.json();
      if (json.success) setData(json.data);
      else setError(json.error || "Could not load the rule checklist.");
    } catch {
      setError("Could not load the rule checklist.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            Rule checklist
          </Typography>
          {data && (
            <>
              <Chip
                size="small"
                label={`${data.passed} within`}
                sx={{ bgcolor: "rgba(143, 203, 180,0.12)", color: themeColors.olive, fontWeight: 600 }}
              />
              {data.failed > 0 && (
                <Chip
                  size="small"
                  label={`${data.failed} outside your limit`}
                  sx={{ bgcolor: "rgba(255, 138, 102,0.12)", color: themeColors.clayText, fontWeight: 600 }}
                />
              )}
              <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                limits: {data.thresholdsSource === "custom" ? "your own file" : "generic defaults"}
              </Typography>
            </>
          )}
          <Box sx={{ flex: 1 }} />
          <Tooltip title="Re-check">
            <span>
              <IconButton size="small" onClick={load} disabled={loading} aria-label="Re-check rules">
                <Refresh fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
        {loading && !data && <LinearProgress />}
        {error && <Alert severity="error">{error}</Alert>}
        {data && (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(5, 1fr)" }, gap: 1.5 }}>
            {data.rules.map((r) => {
              const color =
                r.pass === true ? themeColors.olive : r.pass === false ? themeColors.clayText : themeColors.textMuted;
              const Icon = r.pass === true ? CheckCircleOutlined : r.pass === false ? ErrorOutlined : HelpOutlined;
              return (
                <Box
                  key={r.id}
                  sx={{
                    minWidth: 0,
                    // Dividers between the five checks, not a box around each one.
                    "&:not(:first-of-type)": {
                      borderTop: { xs: "1px solid var(--line)", md: 0 },
                      borderLeft: { xs: 0, md: "1px solid var(--line)" },
                      pt: { xs: 1.5, md: 0 },
                      pl: { md: 1.5 },
                    },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                    <Icon sx={{ fontSize: 18, color }} />
                    <Typography variant="caption" sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
                      {r.label}
                    </Typography>
                  </Box>
                  <Typography variant="h6" sx={{ fontWeight: 600, color, mt: 0.5 }}>
                    {fmtPct(r.actualPct)}
                  </Typography>
                  <Typography variant="caption" sx={{ display: "block", color: themeColors.textSecondary }}>
                    limit {r.kind === "max" ? "≤" : "≥"} {r.limitPct}%
                    {r.pass === false ? " · outside your limit" : r.pass === null ? " · not measured" : ""}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ display: "block", color: themeColors.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    title={r.detail}
                  >
                    {r.detail}
                  </Typography>
                </Box>
              );
            })}
          </Box>
        )}
        {data && (
          <Typography variant="caption" sx={{ display: "block", color: themeColors.textMuted, mt: 1.5 }}>
            Share of NAV {formatCurrency(data.nav, data.currency, 0)} across all books. CFD rows count at
            notional exposure. Fees = trailing 12 months ÷ {data.avgNavDays > 0 ? `average NAV (${data.avgNavDays} snapshot days)` : "current NAV"}.
            {data.excluded.length > 0 && ` Left out: ${data.excluded.join("; ")}.`}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}
