"use client";

import {
  Box,
  Typography,
  Card,
  CardContent,
  CircularProgress,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { themeColors } from "@/lib/theme-constants";
import { formatMoney, formatSignedMoney, plColor } from "./helpers";
import type { CurrencyTotals, Summary } from "./types";

interface SummaryCardsProps {
  summary: Summary | null;
  summaryLoading: boolean;
}

const capsLabel = {
  color: themeColors.textMuted,
};

/** One line per currency — amounts in different currencies are not added. */
function PerCurrency({
  rows,
  pick,
  signed,
}: {
  rows: CurrencyTotals[];
  pick: (r: CurrencyTotals) => number;
  signed?: boolean;
}) {
  if (rows.length === 0)
    return (
      <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
        —
      </Typography>
    );
  return (
    <Box sx={{ mt: 0.5 }}>
      {rows.map((r) => {
        const v = pick(r);
        return (
          <Typography
            key={r.currency}
            variant={rows.length > 1 ? "h6" : "h5"}
            sx={{ fontWeight: 600, color: signed ? plColor(v) : undefined }}
          >
            {signed ? formatSignedMoney(v, r.currency) : formatMoney(v, r.currency)}
          </Typography>
        );
      })}
    </Box>
  );
}

export function SummaryCards({ summary, summaryLoading }: SummaryCardsProps) {
  const rows = summary?.byCurrency ?? [];
  const openRows = rows.filter((r) => r.openLots > 0);
  const closedRows = rows.filter((r) => r.closedLots > 0);
  const unpriced = rows.reduce((s, r) => s + r.unpricedOpenLots, 0);
  const spinner = <CircularProgress size={20} sx={{ color: themeColors.gold }} />;

  return (
    <Grid container spacing={2} sx={{ mb: 3 }}>
      <Grid size={{ xs: 12, sm: 4 }}>
        <Card>
          <CardContent>
            <Typography variant="caption" sx={capsLabel}>
              Total Cost Basis
            </Typography>
            {summaryLoading ? spinner : <PerCurrency rows={openRows} pick={(r) => r.costBasis} />}
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              Open lots, each in its own currency
            </Typography>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <Card>
          <CardContent>
            <Typography variant="caption" sx={capsLabel}>
              Unrealized Gain/Loss
            </Typography>
            {summaryLoading ? (
              spinner
            ) : (
              <PerCurrency rows={openRows} pick={(r) => r.unrealizedGain} signed />
            )}
            {unpriced > 0 && (
              <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                {unpriced} open lot{unpriced === 1 ? "" : "s"} without a quote in
                the lot currency — not counted
              </Typography>
            )}
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <Card>
          <CardContent>
            <Typography variant="caption" sx={capsLabel}>
              Realized Gain/Loss
            </Typography>
            {summaryLoading ? (
              spinner
            ) : (
              <PerCurrency rows={closedRows} pick={(r) => r.realizedGain} signed />
            )}
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              All closed lots
            </Typography>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  );
}
