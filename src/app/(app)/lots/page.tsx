"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Button,
  CircularProgress,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from "@mui/material";
import { FileDownload } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type {
  Lot,
  Pagination,
  Summary,
  Portfolio,
  SortField,
  SortDir,
} from "./components/types";
import { SummaryCards } from "./components/SummaryCards";
import { FiltersCard } from "./components/FiltersCard";
import { LotsTable } from "./components/LotsTable";
import { GainsSummary } from "./components/GainsSummary";
import { isSyncedBroker } from "@/lib/services/syncedBrokers";

export default function LotsPage() {
  const router = useRouter();
  const [lots, setLots] = useState<Lot[]>([]);
  // Captured once at mount. Calling Date.now() directly inside the sort useMemo
  // runs during render and violates react-hooks/purity; a state initializer is
  // the allowed place to read the clock once.
  const [nowMs] = useState(() => Date.now());
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 0,
  });
  const [summary, setSummary] = useState<Summary | null>(null);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const [rebuildMessage, setRebuildMessage] = useState<{
    severity: "success" | "warning" | "error";
    text: string;
  } | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  // A failed load must say so — an empty table looks like "no lots".
  const [lotsError, setLotsError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  // Filters
  const [selectedPortfolio, setSelectedPortfolio] = useState("");
  const [method, setMethod] = useState<"FIFO" | "LIFO">("FIFO");
  const [statusFilter, setStatusFilter] = useState("");
  const [tickerFilter, setTickerFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  // Sorting
  const [sortField, setSortField] = useState<SortField>("openDate");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const loadPortfolios = useCallback(async () => {
    try {
      const res = await fetch("/api/portfolio");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setPortfolios(
          json.data.map((p: Portfolio) => ({
            id: p.id,
            name: p.name,
            broker: p.broker,
          })),
        );
      }
    } catch {
      /* silent */
    }
  }, []);

  const loadLots = useCallback(
    async (page = 1) => {
      setLoading(true);
      setLotsError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "50",
        });
        if (selectedPortfolio) params.set("portfolioId", selectedPortfolio);
        if (statusFilter) params.set("status", statusFilter);
        if (tickerFilter) params.set("ticker", tickerFilter);
        if (from) params.set("from", from);
        if (to) params.set("to", to);

        const res = await fetch(`/api/lots?${params}`);
        const json = await res.json().catch(() => null);
        if (res.ok && json?.success) {
          setLots(json.data.lots);
          setPagination(json.data.pagination);
        } else {
          setLotsError(json?.error ?? `Could not load the lots (HTTP ${res.status}).`);
        }
      } catch {
        setLotsError("Could not load the lots — network error.");
      }
      setLoading(false);
    },
    [selectedPortfolio, statusFilter, tickerFilter, from, to],
  );

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const params = new URLSearchParams();
      if (selectedPortfolio) params.set("portfolioId", selectedPortfolio);

      const res = await fetch(`/api/lots/summary?${params}`);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        setSummary(json.data);
      } else {
        setSummaryError(json?.error ?? `Could not load the summary (HTTP ${res.status}).`);
      }
    } catch {
      setSummaryError("Could not load the summary — network error.");
    }
    setSummaryLoading(false);
  }, [selectedPortfolio]);

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios]);

  useEffect(() => {
    loadLots();
    loadSummary();
  }, [loadLots, loadSummary]);

  const selectedPortfolioInfo = portfolios.find(
    (p) => p.id === selectedPortfolio,
  );
  const rebuildBlockedReason =
    selectedPortfolioInfo?.broker === "manual"
      ? "Manual portfolio — its lots hold the broker's own results and are never rebuilt from trades."
      : selectedPortfolioInfo && isSyncedBroker(selectedPortfolioInfo.broker)
        ? "Broker-synced book — its lots keep the broker's own results and are never rebuilt from trades."
        : null;

  const handleRebuild = useCallback(async () => {
    setConfirmRebuild(false);
    if (!selectedPortfolio) return;
    setRebuilding(true);
    setRebuildMessage(null);
    try {
      const res = await fetch("/api/lots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portfolioId: selectedPortfolio, method }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        const warn: string[] = Array.isArray(json.data.warnings) ? json.data.warnings : [];
        setRebuildMessage({
          severity: warn.length > 0 ? "warning" : "success",
          text: [json.data.message, ...warn].join(" — "),
        });
        loadLots();
        loadSummary();
      } else {
        setRebuildMessage({
          severity: "error",
          text: json?.error ?? `Rebuild failed (HTTP ${res.status})`,
        });
      }
    } catch {
      setRebuildMessage({ severity: "error", text: "Rebuild failed — network error" });
    }
    setRebuilding(false);
  }, [selectedPortfolio, method, loadLots, loadSummary]);

  const handleMethodChange = useCallback(
    (_: React.MouseEvent<HTMLElement>, newMethod: "FIFO" | "LIFO" | null) => {
      if (newMethod) setMethod(newMethod);
    },
    [],
  );

  const handleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortDir(sortDir === "asc" ? "desc" : "asc");
      } else {
        setSortField(field);
        setSortDir("desc");
      }
    },
    [sortField, sortDir],
  );

  const handleTickerClick = useCallback(
    (ticker: string) => {
      router.push(`/stock/${ticker}`);
    },
    [router],
  );

  // Client-side sort (within current page)
  const sortedLots = useMemo(() => {
    return [...lots].sort((a, b) => {
      const dir = sortDir === "asc" ? 1 : -1;
      switch (sortField) {
        case "ticker":
          return dir * a.ticker.localeCompare(b.ticker);
        case "openDate":
          return (
            dir *
            (new Date(a.openDate).getTime() - new Date(b.openDate).getTime())
          );
        case "shares":
          return dir * (a.shares - b.shares);
        case "costBasis":
          return dir * (a.costBasis - b.costBasis);
        case "gainLoss": {
          const aGain =
            a.status === "CLOSED"
              ? (a.realizedGain ?? 0)
              : (a.closePrice ?? a.costBasis) * a.shares -
                a.costBasis * a.shares;
          const bGain =
            b.status === "CLOSED"
              ? (b.realizedGain ?? 0)
              : (b.closePrice ?? b.costBasis) * b.shares -
                b.costBasis * b.shares;
          return dir * (aGain - bGain);
        }
        case "status":
          return dir * a.status.localeCompare(b.status);
        case "holdingPeriod": {
          const aStart = new Date(a.openDate).getTime();
          const aEnd = a.closeDate
            ? new Date(a.closeDate).getTime()
            : nowMs;
          const bStart = new Date(b.openDate).getTime();
          const bEnd = b.closeDate
            ? new Date(b.closeDate).getTime()
            : nowMs;
          return dir * (aEnd - aStart - (bEnd - bStart));
        }
        default:
          return 0;
      }
    });
  }, [lots, sortField, sortDir, nowMs]);

  if (loading && lots.length === 0) {
    return (
      <>
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      </>
    );
  }

  return (
    <>
      {/* Header */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          mb: 3,
        }}
      >
        <Box>
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Lots and realised results
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Cost-basis lots per account, each in its own currency
          </Typography>
        </Box>
        <Button
          variant="outlined"
          startIcon={<FileDownload />}
          href="/api/lots/export"
          download
        >
          Export CSV
        </Button>
      </Box>

      {rebuildMessage && (
        <Alert
          severity={rebuildMessage.severity}
          onClose={() => setRebuildMessage(null)}
          sx={{ mb: 3 }}
        >
          {rebuildMessage.text}
        </Alert>
      )}

      {(lotsError || summaryError) && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {[lotsError, summaryError].filter(Boolean).join(" ")} The empty table below is not
          &quot;no lots&quot; — reload the page.
        </Alert>
      )}

      <SummaryCards
        summary={summary}
        summaryLoading={summaryLoading}
      />

      <FiltersCard
        portfolios={portfolios}
        selectedPortfolio={selectedPortfolio}
        onSelectedPortfolioChange={setSelectedPortfolio}
        method={method}
        onMethodChange={handleMethodChange}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        tickerFilter={tickerFilter}
        onTickerFilterChange={setTickerFilter}
        from={from}
        onFromChange={setFrom}
        to={to}
        onToChange={setTo}
        onApplyFilters={() => loadLots(1)}
        onRebuild={() => setConfirmRebuild(true)}
        rebuilding={rebuilding}
        rebuildBlockedReason={rebuildBlockedReason}
      />

      <Dialog open={confirmRebuild} onClose={() => setConfirmRebuild(false)}>
        <DialogTitle>Rebuild lots?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This deletes the lots that were derived from trades in{" "}
            <strong>{selectedPortfolioInfo?.name ?? "this portfolio"}</strong>{" "}
            and recomputes them ({method}) from each trade&apos;s price × shares.
            Broker results that were entered by hand or imported are never
            touched — if the portfolio holds any, the rebuild is refused.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmRebuild(false)}>Cancel</Button>
          <Button variant="contained" color="warning" onClick={handleRebuild}>
            Rebuild
          </Button>
        </DialogActions>
      </Dialog>

      <LotsTable
        lots={sortedLots}
        loading={loading}
        pagination={pagination}
        summary={summary}
        sortField={sortField}
        sortDir={sortDir}
        onSort={handleSort}
        onPageChange={loadLots}
        onTickerClick={handleTickerClick}
      />

      {/* Bottom Section: Realized Gains Summary */}
      {summary &&
        (summary.closedLotsCount > 0 || summary.byTicker.length > 0) && (
          <GainsSummary summary={summary} onTickerClick={handleTickerClick} />
        )}
    </>
  );
}
