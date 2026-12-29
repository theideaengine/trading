"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { DeleteOutlined } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { useMoney } from "@/components/ui/BaseCurrency";

export interface MwrView {
  annualizedPct: number | null;
  /** Return over the whole span, not a yearly rate. */
  periodPct: number | null;
  spanDays: number;
  /** Today's value of the portfolio could not be worked out. */
  navMissing?: boolean;
  since: string | null;
  flows: number;
}
export interface TwrView {
  totalPct: number | null;
  annualizedPct: number | null;
  periods: number;
}

interface FlowRow {
  id: string;
  portfolioId: string;
  date: string;
  amount: number;
  source: string;
  externalId: string | null;
  note: string | null;
}

const pct = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);
const plColor = (n: number | null) => (n == null ? themeColors.textMuted : n >= 0 ? themeColors.success : themeColors.error);

function Kpi({ label, value, sub, color }: { label: string; value: string; sub: string; color?: string }) {
  return (
    <Card sx={{ height: "100%" }}>
      <CardContent>
        <Typography variant="caption" sx={{ color: themeColors.textMuted, fontSize: "0.8125rem" }}>
          {label}
        </Typography>
        <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5, color: color ?? themeColors.ink }}>
          {value}
        </Typography>
        <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
          {sub}
        </Typography>
      </CardContent>
    </Card>
  );
}

function mwrNote(mwr: MwrView): string {
  const flows = `${mwr.flows} flow${mwr.flows === 1 ? "" : "s"}`;
  if (mwr.navMissing) return "today's value of this portfolio is not available right now";
  if (mwr.annualizedPct != null)
    return `a year, on your own deposits and withdrawals since ${mwr.since} (${flows}) and today's value (positions and recorded cash)`;
  if (mwr.periodPct != null)
    return `over ${mwr.spanDays} days since ${mwr.since} (${flows}), not a yearly rate: under a year is not annualised`;
  if (mwr.flows === 0) return "needs at least one external flow (deposit/withdrawal) — add one below or run a broker sync";
  if (mwr.spanDays < 365) return `not enough to work out a return yet from ${flows} since ${mwr.since}`;
  return `no rate between −100 % and +1,000 % a year fits ${flows} since ${mwr.since} and today's value — a deposit or withdrawal is probably missing`;
}

/** #4: XIRR next to TWR, plus the external-flows table that feeds both. */
export function ReturnsAndFlows({
  portfolioId,
  mwr,
  twr,
  onFlowsChanged,
}: {
  portfolioId: string;
  mwr: MwrView;
  twr: TwrView;
  onFlowsChanged: () => void;
}) {
  const { currency, money } = useMoney();
  const shortSpan = mwr.annualizedPct == null && mwr.periodPct != null;
  const [flows, setFlows] = useState<FlowRow[]>([]);
  const [net, setNet] = useState(0);
  const [form, setForm] = useState({ date: "", amount: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ severity: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/performance/flows?portfolioId=${encodeURIComponent(portfolioId)}`);
      const json = await res.json();
      if (json.success) {
        setFlows(json.data.flows);
        setNet(json.data.net);
      }
    } catch {
      /* silent */
    }
  }, [portfolioId]);

  useEffect(() => {
    if (portfolioId) void load();
  }, [portfolioId, load]);

  const add = async () => {
    const amount = Number(form.amount);
    if (!form.date || !Number.isFinite(amount) || amount === 0) {
      setMsg({ severity: "error", text: "Date and a non-zero amount are needed (deposit +, withdrawal −)." });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/performance/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portfolioId, date: form.date, amount: amount, note: form.note || undefined }),
      });
      const json = await res.json();
      if (json.success) {
        setForm({ date: "", amount: "", note: "" });
        await load();
        onFlowsChanged();
      } else setMsg({ severity: "error", text: json.error || "Could not add the flow." });
    } catch {
      setMsg({ severity: "error", text: "Could not add the flow." });
    }
    setBusy(false);
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/performance/flows", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (json.success) {
        await load();
        onFlowsChanged();
      } else setMsg({ severity: "error", text: json.error || "Could not delete the flow." });
    } catch {
      setMsg({ severity: "error", text: "Could not delete the flow." });
    }
    setBusy(false);
  };

  return (
    <>
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Kpi
            label={shortSpan ? "Money-weighted" : "Money-weighted (XIRR)"}
            value={pct(shortSpan ? mwr.periodPct : mwr.annualizedPct)}
            sub={mwrNote(mwr)}
            color={plColor(shortSpan ? mwr.periodPct : mwr.annualizedPct)}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Kpi
            label="Time-weighted (TWR)"
            value={pct(twr.totalPct)}
            sub={
              twr.totalPct == null
                ? "needs two daily snapshots in the window — one is taken the first time you open the app each day"
                : `over the window, flows stripped (${twr.periods} daily step${twr.periods === 1 ? "" : "s"})${twr.annualizedPct != null ? ` · ${pct(twr.annualizedPct)} a year` : ""}`
            }
            color={plColor(twr.totalPct)}
          />
        </Grid>
      </Grid>

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, mb: 1.5 }}>
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              External cash flows
            </Typography>
            <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
              net {money(net, true)} · deposits +, withdrawals − · {currency} · IBKR/T212 rows arrive with the broker sync
            </Typography>
          </Box>
          {msg && (
            <Alert severity={msg.severity} onClose={() => setMsg(null)} sx={{ mb: 2 }}>
              {msg.text}
            </Alert>
          )}
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
            <TextField
              size="small"
              type="date"
              label="Date"
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              size="small"
              label={`Amount (${currency})`}
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              slotProps={{ htmlInput: { inputMode: "decimal" } }}
              sx={{ width: 150 }}
            />
            <TextField
              size="small"
              label="Note"
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              slotProps={{ htmlInput: { maxLength: 120 } }}
              sx={{ minWidth: 200 }}
            />
            <Button variant="contained" size="small" onClick={add} disabled={busy}>
              Add flow
            </Button>
          </Box>
          {flows.length === 0 ? (
            <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
              No flows recorded for this book.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  {["Date", "Amount", "Source", "Note", ""].map((h) => (
                    <TableCell key={h || "x"} align={h === "Amount" ? "right" : "left"} sx={{ color: themeColors.textMuted, fontWeight: 600 }}>
                      {h}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {flows.map((f) => (
                  <TableRow key={f.id} hover>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{f.date}</TableCell>
                    <TableCell align="right" sx={{ color: plColor(f.amount), fontWeight: 600 }}>
                      {money(f.amount, true)}
                    </TableCell>
                    <TableCell>
                      <Chip label={f.source} size="small" sx={{ height: 18, fontSize: "0.75rem" }} />
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textSecondary }}>{f.note ?? ""}</TableCell>
                    <TableCell align="right">
                      {f.source === "manual" && (
                        <Tooltip title="Delete this manual flow">
                          <IconButton size="small" onClick={() => remove(f.id)} disabled={busy}>
                            <DeleteOutlined fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
