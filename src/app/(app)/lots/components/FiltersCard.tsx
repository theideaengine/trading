"use client";

import {
  Box,
  Card,
  CardContent,
  TextField,
  Button,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Refresh } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { Portfolio } from "./types";

interface FiltersCardProps {
  portfolios: Portfolio[];
  selectedPortfolio: string;
  onSelectedPortfolioChange: (value: string) => void;
  method: "FIFO" | "LIFO";
  onMethodChange: (
    event: React.MouseEvent<HTMLElement>,
    value: "FIFO" | "LIFO" | null,
  ) => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  tickerFilter: string;
  onTickerFilterChange: (value: string) => void;
  from: string;
  onFromChange: (value: string) => void;
  to: string;
  onToChange: (value: string) => void;
  onApplyFilters: () => void;
  onRebuild: () => void;
  rebuilding: boolean;
  /** Set when the selected portfolio must not be rebuilt (e.g. manual). */
  rebuildBlockedReason?: string | null;
}

export function FiltersCard({
  portfolios,
  selectedPortfolio,
  onSelectedPortfolioChange,
  method,
  onMethodChange,
  statusFilter,
  onStatusFilterChange,
  tickerFilter,
  onTickerFilterChange,
  from,
  onFromChange,
  to,
  onToChange,
  onApplyFilters,
  onRebuild,
  rebuilding,
  rebuildBlockedReason = null,
}: FiltersCardProps) {
  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Grid container spacing={2} sx={{ alignItems: "center" }}>
          <Grid size={{ xs: 12, sm: 3 }}>
            <FormControl fullWidth size="small">
              <InputLabel>Portfolio</InputLabel>
              <Select
                value={selectedPortfolio}
                onChange={(e) => onSelectedPortfolioChange(e.target.value)}
                label="Portfolio"
              >
                <MenuItem value="">All Portfolios</MenuItem>
                {portfolios.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name} ({p.broker})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid size={{ xs: 6, sm: 2 }}>
            <ToggleButtonGroup
              value={method}
              exclusive
              onChange={onMethodChange}
              size="small"
              fullWidth
              sx={{
                "& .MuiToggleButton-root": {
                  color: themeColors.textSecondary,
                  borderColor: themeColors.line,
                  "&.Mui-selected": {
                    backgroundColor: "rgba(255, 138, 102, 0.15)",
                    color: themeColors.gold,
                    borderColor: "rgba(255, 138, 102, 0.3)",
                  },
                },
              }}
            >
              <ToggleButton value="FIFO">FIFO</ToggleButton>
              <ToggleButton value="LIFO">LIFO</ToggleButton>
            </ToggleButtonGroup>
          </Grid>
          <Grid size={{ xs: 6, sm: 2 }}>
            <FormControl fullWidth size="small">
              <InputLabel>Status</InputLabel>
              <Select
                value={statusFilter}
                onChange={(e) => onStatusFilterChange(e.target.value)}
                label="Status"
              >
                <MenuItem value="">All</MenuItem>
                <MenuItem value="OPEN">Open</MenuItem>
                <MenuItem value="CLOSED">Closed</MenuItem>
              </Select>
            </FormControl>
          </Grid>
          <Grid size={{ xs: 12, sm: 2 }}>
            <TextField
              fullWidth
              size="small"
              label="Ticker"
              value={tickerFilter}
              onChange={(e) =>
                onTickerFilterChange(e.target.value.toUpperCase())
              }
              placeholder="e.g. AAPL"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 1.5 }}>
            <TextField
              fullWidth
              size="small"
              label="From"
              type="date"
              value={from}
              onChange={(e) => onFromChange(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 1.5 }}>
            <TextField
              fullWidth
              size="small"
              label="To"
              type="date"
              value={to}
              onChange={(e) => onToChange(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Grid>
        </Grid>
        <Box
          sx={{
            display: "flex",
            gap: 1,
            mt: 2,
            justifyContent: "flex-end",
          }}
        >
          <Button variant="outlined" size="small" onClick={onApplyFilters}>
            Apply Filters
          </Button>
          <Tooltip
            title={
              rebuildBlockedReason ??
              (selectedPortfolio
                ? "Recompute trade-derived lots from this portfolio's trades"
                : "Select a portfolio first")
            }
          >
            {/* span: a disabled button emits no events, so the tooltip needs a wrapper */}
            <span>
              <Button
                variant="contained"
                size="small"
                startIcon={
                  rebuilding ? (
                    <CircularProgress size={16} sx={{ color: "#071b2b" }} />
                  ) : (
                    <Refresh />
                  )
                }
                onClick={onRebuild}
                disabled={!selectedPortfolio || rebuilding || !!rebuildBlockedReason}
              >
                Rebuild Lots
              </Button>
            </span>
          </Tooltip>
        </Box>
      </CardContent>
    </Card>
  );
}
