"use client";

import {
  Box,
  Typography,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Button,
} from "@mui/material";
import {
  AccountBalance,
  NavigateBefore,
  NavigateNext,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import {
  formatMoney,
  formatSignedMoney,
  plColor,
  holdingPeriod,
} from "./helpers";
import type { Lot, Pagination, Summary, SortField, SortDir } from "./types";

interface LotsTableProps {
  lots: Lot[];
  loading: boolean;
  pagination: Pagination;
  summary: Summary | null;
  sortField: SortField;
  sortDir: SortDir;
  onSort: (field: SortField) => void;
  onPageChange: (page: number) => void;
  onTickerClick: (ticker: string) => void;
}

const sortLabelSx = {
  color: `${themeColors.textMuted} !important`,
  "& .MuiTableSortLabel-icon": {
    color: `${themeColors.textMuted} !important`,
  },
};

export function LotsTable({
  lots,
  loading,
  pagination,
  summary,
  sortField,
  sortDir,
  onSort,
  onPageChange,
  onTickerClick,
}: LotsTableProps) {
  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            mb: 2,
          }}
        >
          <Typography
            variant="h6"
            sx={{ fontWeight: 600, color: themeColors.gold }}
          >
            Lots
          </Typography>
          <Box sx={{ display: "flex", gap: 1 }}>
            <Chip
              label={`${summary?.openLotsCount ?? 0} Open`}
              size="small"
              sx={{
                backgroundColor: "rgba(110, 224, 196,0.15)",
                color: themeColors.success,
              }}
            />
            <Chip
              label={`${summary?.closedLotsCount ?? 0} Closed`}
              size="small"
              sx={{
                backgroundColor: "rgba(157, 177, 194,0.15)",
                color: themeColors.textSecondary,
              }}
            />
          </Box>
        </Box>

        {loading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress sx={{ color: themeColors.gold }} />
          </Box>
        ) : lots.length > 0 ? (
          <>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      <TableSortLabel
                        active={sortField === "ticker"}
                        direction={sortField === "ticker" ? sortDir : "asc"}
                        onClick={() => onSort("ticker")}
                        sx={sortLabelSx}
                      >
                        Ticker
                      </TableSortLabel>
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      <TableSortLabel
                        active={sortField === "openDate"}
                        direction={sortField === "openDate" ? sortDir : "asc"}
                        onClick={() => onSort("openDate")}
                        sx={sortLabelSx}
                      >
                        Open Date
                      </TableSortLabel>
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      <TableSortLabel
                        active={sortField === "shares"}
                        direction={sortField === "shares" ? sortDir : "asc"}
                        onClick={() => onSort("shares")}
                        sx={sortLabelSx}
                      >
                        Shares
                      </TableSortLabel>
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      <TableSortLabel
                        active={sortField === "costBasis"}
                        direction={sortField === "costBasis" ? sortDir : "asc"}
                        onClick={() => onSort("costBasis")}
                        sx={sortLabelSx}
                      >
                        Cost Basis
                      </TableSortLabel>
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Close Price
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Cost / Proceeds
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      <TableSortLabel
                        active={sortField === "gainLoss"}
                        direction={sortField === "gainLoss" ? sortDir : "asc"}
                        onClick={() => onSort("gainLoss")}
                        sx={sortLabelSx}
                      >
                        Gain/Loss
                      </TableSortLabel>
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Gain %
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      <TableSortLabel
                        active={sortField === "status"}
                        direction={sortField === "status" ? sortDir : "asc"}
                        onClick={() => onSort("status")}
                        sx={sortLabelSx}
                      >
                        Status
                      </TableSortLabel>
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      <TableSortLabel
                        active={sortField === "holdingPeriod"}
                        direction={
                          sortField === "holdingPeriod" ? sortDir : "asc"
                        }
                        onClick={() => onSort("holdingPeriod")}
                        sx={sortLabelSx}
                      >
                        Holding
                      </TableSortLabel>
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {lots.map((lot) => {
                    // Closed: proceeds (close price x shares); open: cost.
                    // Both in the lot's own currency.
                    const marketValue =
                      lot.status === "CLOSED"
                        ? (lot.closePrice ?? lot.costBasis) * lot.shares
                        : lot.costBasis * lot.shares;
                    const gainLoss =
                      lot.status === "CLOSED" ? (lot.realizedGain ?? 0) : 0;
                    const gainPct =
                      lot.status === "CLOSED" && lot.costBasis > 0
                        ? (gainLoss / (lot.costBasis * lot.shares)) * 100
                        : 0;

                    return (
                      <TableRow key={lot.id} hover>
                        <TableCell>
                          <Typography
                            sx={{
                              fontWeight: 600,
                              color: themeColors.gold,
                              cursor: "pointer",
                              "&:hover": { textDecoration: "underline" },
                            }}
                            onClick={() => onTickerClick(lot.ticker)}
                          >
                            {lot.ticker}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          {new Date(lot.openDate).toLocaleDateString()}
                        </TableCell>
                        <TableCell align="right">
                          {lot.shares.toFixed(4)}
                        </TableCell>
                        <TableCell align="right">
                          {formatMoney(lot.costBasis, lot.currency)}
                        </TableCell>
                        <TableCell align="right">
                          {lot.status === "CLOSED" && lot.closePrice != null
                            ? formatMoney(lot.closePrice, lot.currency)
                            : "-"}
                        </TableCell>
                        <TableCell align="right">
                          {formatMoney(marketValue, lot.currency)}
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{
                            color:
                              lot.status === "CLOSED"
                                ? plColor(gainLoss)
                                : themeColors.textSecondary,
                            fontWeight: 600,
                          }}
                        >
                          {lot.status === "CLOSED"
                            ? formatSignedMoney(gainLoss, lot.currency)
                            : "-"}
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{
                            color:
                              lot.status === "CLOSED"
                                ? plColor(gainPct)
                                : themeColors.textSecondary,
                          }}
                        >
                          {lot.status === "CLOSED"
                            ? `${gainPct >= 0 ? "+" : ""}${gainPct.toFixed(1)}%`
                            : "-"}
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={lot.status}
                            size="small"
                            sx={{
                              fontWeight: 600,
                              fontSize: "0.75rem",
                              backgroundColor:
                                lot.status === "OPEN"
                                  ? "rgba(110, 224, 196,0.15)"
                                  : "rgba(157, 177, 194,0.15)",
                              color:
                                lot.status === "OPEN"
                                  ? themeColors.success
                                  : themeColors.textSecondary,
                            }}
                          />
                        </TableCell>
                        <TableCell>
                          <Typography
                            variant="body2"
                            sx={{ color: themeColors.textSecondary }}
                          >
                            {holdingPeriod(lot.openDate, lot.closeDate)}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>

            {/* Pagination */}
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                mt: 2,
              }}
            >
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                {pagination.total} lot{pagination.total !== 1 ? "s" : ""} total
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Button
                  size="small"
                  disabled={pagination.page <= 1}
                  onClick={() => onPageChange(pagination.page - 1)}
                  startIcon={<NavigateBefore />}
                >
                  Prev
                </Button>
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.textSecondary }}
                >
                  Page {pagination.page} of {pagination.totalPages || 1}
                </Typography>
                <Button
                  size="small"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => onPageChange(pagination.page + 1)}
                  endIcon={<NavigateNext />}
                >
                  Next
                </Button>
              </Box>
            </Box>
          </>
        ) : (
          <Box sx={{ textAlign: "center", py: 6 }}>
            <AccountBalance
              sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
            />
            <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
              No lots found
            </Typography>
            <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
              Select a portfolio and click &quot;Rebuild Lots&quot; to generate
              lots from your trades
            </Typography>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
