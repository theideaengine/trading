"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  CircularProgress,
  Alert,
  Chip,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { CloudSync } from "@mui/icons-material";
import PdfImportCard from "./components/PdfImportCard";
import { themeColors } from "@/lib/theme-constants";

/* Broker Sync status.
 * Reads GET /api/portfolio/sync (what the last T212 / IBKR Flex pulls left in the
 * DB); "Sync now" calls POST /api/portfolio/sync — the same pull as Portfolio. */

interface BrokerStatus {
  broker: "T212" | "IBKR";
  book: string;
  configured: boolean;
  bookExists: boolean;
  lastSyncedAt: string | null;
  positions: number;
  accountValue: number | null;
  cash: number | null;
  currency: string | null;
}

interface SyncResult {
  broker: "T212" | "IBKR";
  ok: boolean;
  message: string;
}

const LABEL: Record<BrokerStatus["broker"], { name: string; cadence: string }> = {
  T212: { name: "Trading 212 Invest", cadence: "Public API — live" },
  IBKR: { name: "Interactive Brokers", cadence: "Flex Web Service — end of day" },
};

function money(n: number | null, ccy: string | null) {
  if (n === null) return "—";
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: ccy || "EUR",
    maximumFractionDigits: 0,
  });
}

function when(iso: string | null) {
  if (!iso) return "Never";
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  const ago =
    mins < 60 ? `${mins} min ago` : mins < 2880 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
  return `${d.toLocaleString()} (${ago})`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", py: 0.5, gap: 2 }}>
      <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 600, textAlign: "right" }}>
        {value}
      </Typography>
    </Box>
  );
}

export default function BrokerSyncPage() {
  const [brokers, setBrokers] = useState<BrokerStatus[]>([]);
  const [results, setResults] = useState<SyncResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the administrator may sync (the credentials are app-wide); null = not loaded yet.
  const [canSync, setCanSync] = useState<boolean | null>(null);
  const [syncReason, setSyncReason] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/portfolio/sync");
      const json = await res.json();
      if (json.success) {
        setBrokers(json.data.brokers);
        setCanSync(json.data.canSync !== false);
        setSyncReason(json.data.reason ?? null);
      } else setError(json.error || "Could not load sync status");
    } catch {
      setError("Could not load sync status");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/portfolio/sync", { method: "POST" });
      const json = await res.json();
      if (json.success) setResults(json.data.results);
      else setError(json.error || "Sync failed");
    } catch {
      setError("Sync failed");
    }
    await load();
    setSyncing(false);
  };

  return (
    <>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 2,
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
            Broker Sync
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Read-only pulls from Trading 212 and IBKR Flex into the synced books
          </Typography>
        </Box>
        {canSync !== false && (
          <Button
            variant="contained"
            startIcon={syncing ? <CircularProgress size={16} /> : <CloudSync />}
            onClick={handleSync}
            disabled={syncing || loading}
          >
            {syncing ? "Syncing..." : "Sync now"}
          </Button>
        )}
      </Box>

      {canSync === false && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {syncReason ?? "Sync is limited to the administrator account."}
        </Alert>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {results.map((r) => (
        <Alert key={r.broker} severity={r.ok ? "success" : "warning"} sx={{ mb: 1 }}>
          {r.message}
        </Alert>
      ))}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      ) : (
        <Grid container spacing={2} sx={{ mt: results.length ? 2 : 0 }}>
          {brokers.map((b) => (
            <Grid key={b.broker} size={{ xs: 12, md: 6 }}>
              <Card>
                <CardContent>
                  <Box
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      mb: 1.5,
                      gap: 1,
                    }}
                  >
                    <Box>
                      <Typography variant="h6" sx={{ fontWeight: 600 }}>
                        {LABEL[b.broker].name}
                      </Typography>
                      <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                        {LABEL[b.broker].cadence}
                      </Typography>
                    </Box>
                    <Chip
                      size="small"
                      label={b.configured ? "Configured" : "Not configured"}
                      color={b.configured ? "success" : "default"}
                      variant={b.configured ? "filled" : "outlined"}
                    />
                  </Box>
                  <Row label="Book" value={b.bookExists ? b.book : `${b.book} (not created yet)`} />
                  <Row label="Last sync" value={when(b.lastSyncedAt)} />
                  <Row label="Positions" value={String(b.positions)} />
                  <Row label="Account value" value={money(b.accountValue, b.currency)} />
                  <Row label="Cash" value={money(b.cash, b.currency)} />
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
      )}

      <PdfImportCard />

      <Typography variant="caption" sx={{ display: "block", mt: 3, color: themeColors.textMuted }}>
        Last sync = the book&apos;s last update (a sync rewrites cash and value). Credentials come from the
        compose env files outside the repo; a missing file shows as &ldquo;Not configured&rdquo;.
      </Typography>
    </>
  );
}
