"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Button,
  Alert,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Calculate, Assessment, Groups } from "@mui/icons-material";
import MarkdownMessage from "@/components/ui/MarkdownMessage";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";

interface DcfResult {
  currency?: string;
  fairValuePerShare: number | null;
  currentPrice: number | null;
  upsidePct: number | null;
  verdict: string | null;
  enterpriseValue: number | null;
  assumptions: {
    growthRate: number;
    terminalGrowth: number;
    discountRate: number;
    projectionYears: number;
    baseFcf: number | null;
  };
  error?: string;
}

interface RiskMetrics {
  annual_return: number;
  annual_volatility: number;
  sharpe_ratio: number;
  sortino_ratio: number;
  var_95_daily: number;
  cvar_95_daily: number;
  max_drawdown: number;
  win_rate: number;
  trading_days: number;
}

interface PanelEntry {
  persona: string;
  name: string;
  lens: string;
  content: string;
  error: boolean;
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "space-between",
        py: 0.7,
        borderBottom: "1px solid rgba(180, 214, 240, 0.06)",
      }}
    >
      <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {value}
      </Typography>
    </Box>
  );
}

export default function StockAnalysisTab({ ticker }: { ticker: string }) {
  const [dcf, setDcf] = useState<DcfResult | null>(null);
  const [risk, setRisk] = useState<RiskMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  const [panel, setPanel] = useState<PanelEntry[] | null>(null);
  const [panelLoading, setPanelLoading] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dcfRes, riskRes] = await Promise.all([
        fetch("/api/analytics/dcf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticker }),
        }),
        fetch("/api/analytics/risk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tickers: [ticker], period: "1y" }),
        }),
      ]);
      const dcfJson = await dcfRes.json();
      const riskJson = await riskRes.json();
      if (dcfJson.success) setDcf(dcfJson.data);
      if (riskJson.success) setRisk(riskJson.data.metrics?.[ticker] ?? null);
    } catch {
      /* silent */
    }
    setLoading(false);
  }, [ticker]);

  useEffect(() => {
    load();
  }, [load]);

  const runPanel = async () => {
    setPanelLoading(true);
    setPanelError(null);
    try {
      const res = await fetch("/api/ai/panel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker }),
      });
      const json = await res.json();
      if (json.success) setPanel(json.data.panel);
      else setPanelError(json.error || "Panel failed");
    } catch {
      setPanelError("Failed to reach AI service");
    }
    setPanelLoading(false);
  };

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
        <CircularProgress sx={{ color: themeColors.gold }} />
      </Box>
    );
  }

  const verdictColor =
    dcf?.verdict === "Undervalued"
      ? themeColors.success
      : dcf?.verdict === "Overvalued"
        ? themeColors.error
        : themeColors.textPrimary;

  return (
    <Box>
      <Grid container spacing={3} sx={{ mb: 3 }}>
        {/* DCF */}
        <Grid size={{ xs: 12, md: 6 }}>
          <Card>
            <CardContent>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
                <Calculate sx={{ color: themeColors.gold }} />
                <Typography sx={{ color: themeColors.gold, fontWeight: 600 }}>
                  DCF Valuation
                </Typography>
              </Box>
              {dcf?.error || !dcf?.fairValuePerShare ? (
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.textMuted, py: 2 }}
                >
                  {dcf?.error ?? "DCF unavailable for this ticker."}
                </Typography>
              ) : (
                <>
                  <Box sx={{ display: "flex", gap: 3, mb: 1.5 }}>
                    <Box>
                      <Typography
                        variant="caption"
                        sx={{ color: themeColors.textMuted }}
                      >
                        Fair Value
                      </Typography>
                      <Typography variant="h6" sx={{ fontWeight: 600 }}>
                        {formatPrice(dcf.fairValuePerShare, dcf.currency)}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography
                        variant="caption"
                        sx={{ color: themeColors.textMuted }}
                      >
                        Upside
                      </Typography>
                      <Typography
                        variant="h6"
                        sx={{ fontWeight: 600, color: verdictColor }}
                      >
                        {dcf.upsidePct !== null
                          ? `${dcf.upsidePct > 0 ? "+" : ""}${dcf.upsidePct.toFixed(1)}%`
                          : "—"}
                      </Typography>
                    </Box>
                    {dcf.verdict && (
                      <Chip
                        label={dcf.verdict}
                        size="small"
                        sx={{
                          alignSelf: "center",
                          color: verdictColor,
                          borderColor: verdictColor,
                        }}
                        variant="outlined"
                      />
                    )}
                  </Box>
                  <MetricRow
                    label="Growth rate"
                    value={`${(dcf.assumptions.growthRate * 100).toFixed(1)}%`}
                  />
                  <MetricRow
                    label="Discount rate (WACC)"
                    value={`${(dcf.assumptions.discountRate * 100).toFixed(1)}%`}
                  />
                  <MetricRow
                    label="Terminal growth"
                    value={`${(dcf.assumptions.terminalGrowth * 100).toFixed(1)}%`}
                  />
                  <MetricRow
                    label="Projection"
                    value={`${dcf.assumptions.projectionYears} yrs`}
                  />
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted, mt: 1, display: "block" }}
                  >
                    Present value of the projected free cash flow divided by the shares; debt and cash are not added or
                    taken off. Assumptions are editable in the API. Distinct from FMP&apos;s own DCF figure.
                  </Typography>
                </>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* Risk metrics */}
        <Grid size={{ xs: 12, md: 6 }}>
          <Card>
            <CardContent>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
                <Assessment sx={{ color: themeColors.gold }} />
                <Typography sx={{ color: themeColors.gold, fontWeight: 600 }}>
                  Risk Metrics (1y)
                </Typography>
              </Box>
              {!risk ? (
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.textMuted, py: 2 }}
                >
                  Insufficient price history.
                </Typography>
              ) : (
                <>
                  <MetricRow
                    label="Mean return, annualised"
                    value={`${risk.annual_return.toFixed(2)}%`}
                  />
                  <MetricRow
                    label="Annual volatility"
                    value={`${risk.annual_volatility.toFixed(2)}%`}
                  />
                  <MetricRow
                    label="Sharpe ratio"
                    value={risk.sharpe_ratio.toFixed(3)}
                  />
                  <MetricRow
                    label="Sortino ratio"
                    value={risk.sortino_ratio.toFixed(3)}
                  />
                  <MetricRow
                    label="VaR (95%, daily)"
                    value={`${risk.var_95_daily.toFixed(2)}%`}
                  />
                  <MetricRow
                    label="CVaR (95%, daily)"
                    value={`${risk.cvar_95_daily.toFixed(2)}%`}
                  />
                  <MetricRow
                    label="Max drawdown"
                    value={`${risk.max_drawdown.toFixed(2)}%`}
                  />
                  <MetricRow
                    label="Win rate"
                    value={`${risk.win_rate.toFixed(1)}%`}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Persona panel */}
      <Card>
        <CardContent>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              mb: 2,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <Groups sx={{ color: themeColors.gold }} />
              <Typography sx={{ color: themeColors.gold, fontWeight: 600 }}>
                Investor Persona Panel
              </Typography>
            </Box>
            <Button
              variant="outlined"
              onClick={runPanel}
              disabled={panelLoading}
              sx={{ borderColor: themeColors.gold, color: themeColors.gold }}
            >
              {panelLoading ? (
                <CircularProgress size={18} sx={{ color: themeColors.gold }} />
              ) : (
                "Run panel"
              )}
            </Button>
          </Box>

          {panelError && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {panelError}
            </Alert>
          )}

          {!panel && !panelLoading && !panelError && (
            <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
              Analyze {ticker} through five investing styles (Buffett, Lynch,
              Graham, Munger, Marks). The AI writes all of it, none of these
              investors did. Runs 5 AI calls.
            </Typography>
          )}

          {panelLoading && (
            <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
              Consulting five investors…
            </Typography>
          )}

          {panel && (
            <Grid container spacing={2}>
              {panel.map((p) => (
                <Grid key={p.persona} size={{ xs: 12, md: 6 }}>
                  {/* One card holds the panel; each investor is a section of it, not a card of its own. */}
                  <Box sx={{ height: "100%", borderTop: "1px solid var(--line)", pt: 2 }}>
                    <Box>
                      <Box
                        sx={{
                          display: "flex",
                          alignItems: "baseline",
                          gap: 1,
                          mb: 1,
                        }}
                      >
                        <Typography sx={{ fontWeight: 600 }}>
                          {p.name}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{ color: themeColors.textMuted }}
                        >
                          {p.lens}
                        </Typography>
                      </Box>
                      <MarkdownMessage content={p.content} />
                    </Box>
                  </Box>
                </Grid>
              ))}
            </Grid>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
