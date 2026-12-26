"use client";

/* Ownership tab on /stock/[ticker]: SEC Form 4 insider transactions with the
 * 90-day open-market net, and institutional holders (Yahoo, 13F-derived).
 * Information only. */

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControlLabel,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { themeColors } from "@/lib/theme-constants";

interface InsiderTx {
  filingDate: string | null;
  accession: string | null;
  owner: string;
  role: string;
  security: string;
  date: string | null;
  code: string;
  acquiredDisposed: "A" | "D" | null;
  shares: number | null;
  price: number | null;
  value: number | null;
  sharesAfter: number | null;
  directIndirect: "D" | "I" | null;
  derivative: boolean;
  plan10b51: boolean;
}

interface InsiderSummary {
  days: number;
  buys: number;
  sells: number;
  valueBought: number;
  valueSold: number;
  netValue: number;
  netShares: number;
}

type InsidersResp =
  | { available: false; reason: string }
  | {
      available: true;
      cik: number;
      filingsRead: number;
      filingsFailed: number;
      transactions: InsiderTx[];
      summary90d: InsiderSummary;
      fetchedAt: string;
      source: string;
    };

interface HolderRow {
  organization: string;
  pctHeld: number | null;
  shares: number | null;
  value: number | null;
  pctChange: number | null;
  reportDate: string | null;
}

type HoldersResp =
  | { available: false; reason: string }
  | {
      available: true;
      insidersPercentHeld: number | null;
      institutionsPercentHeld: number | null;
      institutionsFloatPercentHeld: number | null;
      institutionsCount: number | null;
      institutions: HolderRow[];
      source: string;
    };

const CODE_LABELS: Record<string, string> = {
  P: "Open-market buy",
  S: "Open-market sale",
  A: "Grant / award",
  M: "Option exercise",
  X: "Option exercise",
  C: "Conversion",
  F: "Tax withholding",
  G: "Gift",
  D: "Disposed to issuer",
  J: "Other",
  W: "Will / inheritance",
};

const n0 = (v: number | null) => (v == null ? "—" : v.toLocaleString("en-GB", { maximumFractionDigits: 0 }));
const usd = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("en-GB", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const pct = (v: number | null, digits = 1) => (v == null ? "—" : `${(v * 100).toFixed(digits)}%`);
const compactUsd = (v: number) =>
  `${v < 0 ? "−" : v > 0 ? "+" : ""}$${Math.abs(v).toLocaleString("en-GB", { notation: "compact", maximumFractionDigits: 1 })}`;

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <Card sx={{ height: "100%" }}>
      <CardContent>
        <Typography variant="caption" sx={{ color: themeColors.textMuted, fontSize: "0.8125rem" }}>
          {label}
        </Typography>
        <Typography variant="h6" sx={{ fontWeight: 600, mt: 0.5, color: color ?? themeColors.ink }}>
          {value}
        </Typography>
        {sub && (
          <Typography variant="caption" sx={{ color: themeColors.textSecondary }}>
            {sub}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

export default function OwnershipTab({ ticker }: { ticker: string }) {
  const [insiders, setInsiders] = useState<InsidersResp | null>(null);
  const [holders, setHolders] = useState<HoldersResp | null>(null);
  const [insErr, setInsErr] = useState<string | null>(null);
  const [holdErr, setHoldErr] = useState<string | null>(null);
  const [openMarketOnly, setOpenMarketOnly] = useState(false);
  const [retrying, setRetrying] = useState(false);

  /** `refresh` = the Retry button after a partial read: drops the server cache and
   * re-reads EDGAR; the partial result stays on screen until the new one lands. */
  const loadInsiders = useCallback(
    async (refresh: boolean, isCancelled: () => boolean = () => false) => {
      if (refresh) setRetrying(true);
      else setInsiders(null);
      setInsErr(null);
      try {
        const r = await fetch(`/api/stocks/${encodeURIComponent(ticker)}/insiders${refresh ? "?refresh=1" : ""}`);
        const j = await r.json();
        if (isCancelled()) return;
        if (j.success) setInsiders(j.data);
        else setInsErr(j.error || "Could not load insider filings.");
      } catch {
        if (!isCancelled()) setInsErr("Could not load insider filings.");
      } finally {
        if (!isCancelled()) setRetrying(false);
      }
    },
    [ticker],
  );

  useEffect(() => {
    let cancelled = false;
    setHolders(null);
    setHoldErr(null);
    void loadInsiders(false, () => cancelled);
    fetch(`/api/stocks/${encodeURIComponent(ticker)}/holders`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        if (j.success) setHolders(j.data);
        else setHoldErr(j.error || "Could not load holders.");
      })
      .catch(() => !cancelled && setHoldErr("Could not load holders."));
    return () => {
      cancelled = true;
    };
  }, [ticker, loadInsiders]);

  const rows =
    insiders?.available === true
      ? insiders.transactions.filter((t) => !openMarketOnly || (!t.derivative && (t.code === "P" || t.code === "S")))
      : [];

  return (
    <Box>
      {/* Insiders */}
      <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
        Insider transactions (Form 4)
      </Typography>
      {insErr && <Alert severity="error" sx={{ mb: 2 }}>{insErr}</Alert>}
      {!insiders && !insErr && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}>
          <CircularProgress size={18} />
          <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
            Reading SEC filings — the first load for a ticker takes a few seconds.
          </Typography>
        </Box>
      )}
      {insiders?.available === false && (
        <Alert severity="info" sx={{ mb: 3 }}>{insiders.reason}</Alert>
      )}
      {insiders?.available === true && (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat
                label={`Net open-market, ${insiders.summary90d.days} d`}
                value={compactUsd(insiders.summary90d.netValue)}
                color={
                  insiders.summary90d.netValue > 0
                    ? themeColors.success
                    : insiders.summary90d.netValue < 0
                      ? themeColors.error
                      : undefined
                }
                sub="buys − sales, codes P/S"
              />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat label="Open-market buys" value={String(insiders.summary90d.buys)} sub={usd(insiders.summary90d.valueBought)} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat label="Open-market sales" value={String(insiders.summary90d.sells)} sub={usd(insiders.summary90d.valueSold)} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat
                label="Filings read"
                value={String(insiders.filingsRead)}
                sub={insiders.filingsFailed ? `${insiders.filingsFailed} could not be read` : "latest Form 4s, max 40"}
              />
            </Grid>
          </Grid>
          {insiders.filingsFailed > 0 && (
            <Alert
              severity="warning"
              sx={{ mb: 2 }}
              action={
                <Button color="inherit" size="small" onClick={() => void loadInsiders(true)} disabled={retrying}>
                  {retrying ? "Reading…" : "Retry"}
                </Button>
              }
            >
              {insiders.filingsFailed} of {insiders.filingsRead + insiders.filingsFailed} filings not read — the SEC read
              is capped at 60 s, so this list and the 90-day net are incomplete.
            </Alert>
          )}
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 1 }}>
            <FormControlLabel
              control={<Switch size="small" checked={openMarketOnly} onChange={(e) => setOpenMarketOnly(e.target.checked)} />}
              label={<Typography variant="body2">Open-market buys/sales only</Typography>}
            />
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              {insiders.source} · fetched {insiders.fetchedAt.slice(0, 16).replace("T", " ")} UTC
            </Typography>
          </Box>
          <Card sx={{ mb: 4 }}>
            <TableContainer sx={{ maxHeight: 520 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Insider</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell align="right">Shares</TableCell>
                    <TableCell align="right">Price</TableCell>
                    <TableCell align="right">Value</TableCell>
                    <TableCell align="right">Held after</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} sx={{ color: themeColors.textMuted }}>
                        No transactions in the filings read.
                      </TableCell>
                    </TableRow>
                  )}
                  {rows.map((t, i) => (
                    <TableRow key={`${t.accession}-${i}`}>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{t.date ?? "—"}</TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{t.owner}</Typography>
                        <Typography variant="caption" sx={{ color: themeColors.textMuted }}>{t.role}</Typography>
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", alignItems: "center" }}>
                          <Tooltip title={`${t.security}${t.derivative ? " (derivative)" : ""}`}>
                            <Typography variant="body2">{CODE_LABELS[t.code] ?? t.code}</Typography>
                          </Tooltip>
                          {t.plan10b51 && <Chip size="small" label="10b5-1 plan" sx={{ height: 18, fontSize: "0.75rem" }} />}
                          {t.directIndirect === "I" && <Chip size="small" label="indirect" sx={{ height: 18, fontSize: "0.75rem" }} />}
                        </Box>
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{ color: t.acquiredDisposed === "D" ? themeColors.error : t.acquiredDisposed === "A" ? themeColors.success : undefined }}
                      >
                        {t.acquiredDisposed === "D" ? "−" : t.acquiredDisposed === "A" ? "+" : ""}
                        {n0(t.shares)}
                      </TableCell>
                      <TableCell align="right">{t.price == null ? "—" : `$${t.price.toFixed(2)}`}</TableCell>
                      <TableCell align="right">{usd(t.value)}</TableCell>
                      <TableCell align="right">{n0(t.sharesAfter)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      )}

      {/* Holders */}
      <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
        Institutional holders
      </Typography>
      {holdErr && <Alert severity="error">{holdErr}</Alert>}
      {!holders && !holdErr && <CircularProgress size={18} />}
      {holders?.available === false && <Alert severity="info">{holders.reason}</Alert>}
      {holders?.available === true && (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat label="Institutions hold" value={pct(holders.institutionsPercentHeld)} sub="of shares outstanding" />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat label="Of float" value={pct(holders.institutionsFloatPercentHeld)} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat label="Insiders hold" value={pct(holders.insidersPercentHeld, 2)} />
            </Grid>
            <Grid size={{ xs: 6, md: 3 }}>
              <Stat label="Institutions" value={n0(holders.institutionsCount)} />
            </Grid>
          </Grid>
          <Card>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Holder</TableCell>
                  <TableCell align="right">% held</TableCell>
                  <TableCell align="right">Shares</TableCell>
                  <TableCell align="right">Value</TableCell>
                  <TableCell align="right">Change</TableCell>
                  <TableCell>Reported</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {holders.institutions.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} sx={{ color: themeColors.textMuted }}>No holder list.</TableCell>
                  </TableRow>
                )}
                {holders.institutions.map((h) => (
                  <TableRow key={h.organization}>
                    <TableCell>{h.organization}</TableCell>
                    <TableCell align="right">{pct(h.pctHeld, 2)}</TableCell>
                    <TableCell align="right">{n0(h.shares)}</TableCell>
                    <TableCell align="right">{usd(h.value)}</TableCell>
                    <TableCell
                      align="right"
                      sx={{ color: h.pctChange == null ? undefined : h.pctChange >= 0 ? themeColors.success : themeColors.error }}
                    >
                      {h.pctChange == null ? "—" : `${h.pctChange >= 0 ? "+" : ""}${(h.pctChange * 100).toFixed(1)}%`}
                    </TableCell>
                    <TableCell>{h.reportDate ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Typography variant="caption" sx={{ display: "block", color: themeColors.textMuted, mt: 1 }}>
            {holders.source} — 13F filings are quarterly and land up to 45 days after quarter end.
          </Typography>
        </>
      )}
    </Box>
  );
}
