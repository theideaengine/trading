"use client";

import { useState } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  InputAdornment,
  Chip,
  Alert as MuiAlert,
  CircularProgress,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { Flag, NotificationsActive, Search } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { atr } from "@/lib/services/analytics/indicators";
import { formatPrice, getCurrencySymbol } from "@/lib/formatCurrency";

const num = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Box>
      <Typography sx={{ color: themeColors.textMuted, fontWeight: 600, fontSize: "0.8125rem" }}>
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 600, fontSize: "1.35rem", color: color ?? themeColors.ink, lineHeight: 1.2 }}>
        {value}
      </Typography>
    </Box>
  );
}

export default function TradePlanPage() {
  const [ticker, setTicker] = useState("");
  const [current, setCurrent] = useState<number | null>(null);
  // The currency the loaded share trades in: every figure of the plan is in it. Empty until a price is loaded.
  const [currency, setCurrency] = useState("");
  const money = (n: number) => formatPrice(n, currency);
  const sign = currency ? getCurrencySymbol(currency) : "";
  const [priceLoading, setPriceLoading] = useState(false);
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [target, setTarget] = useState("");
  const [account, setAccount] = useState("25000");
  const [riskPct, setRiskPct] = useState("1");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [atrBusy, setAtrBusy] = useState(false);

  const loadPrice = async () => {
    const t = ticker.trim().toUpperCase();
    if (!t) return;
    setPriceLoading(true);
    setCurrent(null);
    try {
      const res = await fetch(`/api/quote/${encodeURIComponent(t)}`);
      const json = await res.json();
      if (json.success && typeof json.data?.price === "number") {
        setCurrent(json.data.price);
        setCurrency(json.data.currency ?? "");
        if (!entry) setEntry(String(json.data.price));
      }
    } catch {
      /* silent */
    }
    setPriceLoading(false);
  };

  const ent = num(entry);
  const stp = num(stop);
  const tgt = num(target);
  const acct = num(account);
  const rPct = num(riskPct);

  const isLong = stp > 0 && ent > 0 ? stp < ent : true;
  const riskPerShare = ent > 0 && stp > 0 ? Math.abs(ent - stp) : 0;
  const rewardPerShare = ent > 0 && tgt > 0 ? Math.abs(tgt - ent) : 0;
  const rr = riskPerShare > 0 && rewardPerShare > 0 ? rewardPerShare / riskPerShare : 0;
  const riskBudget = (acct * rPct) / 100;
  const shares = riskPerShare > 0 ? Math.floor(riskBudget / riskPerShare) : 0;
  const positionSize = shares * ent;
  const riskDollar = shares * riskPerShare;

  const valid = ent > 0 && stp > 0 && tgt > 0 && riskPerShare > 0 && shares > 0;
  // sanity: target must be on the profitable side of entry for the direction
  const targetSane = isLong ? tgt > ent : tgt < ent;

  // Set the target at a chosen R-multiple of the planned risk.
  const setRTarget = (k: number) => {
    if (riskPerShare <= 0 || ent <= 0) return;
    const tg = isLong ? ent + k * riskPerShare : ent - k * riskPerShare;
    setTarget(tg.toFixed(2));
  };

  // Suggest a stop 1×ATR(14) from entry (long bias) — premise-failure + noise
  // buffer, per the Stops lesson. Computes ATR from free daily history.
  const suggestStop = async () => {
    const t = ticker.trim().toUpperCase();
    const base = ent > 0 ? ent : (current ?? 0);
    if (!t || base <= 0) return;
    setAtrBusy(true);
    try {
      const res = await fetch(`/api/stocks/${encodeURIComponent(t)}/history?period=3mo`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data) && json.data.length > 15) {
        const highs = json.data.map((d: { high: number }) => d.high);
        const lows = json.data.map((d: { low: number }) => d.low);
        const closes = json.data.map((d: { close: number }) => d.close);
        const series = atr(highs, lows, closes, 14);
        let a: number | null = null;
        for (let i = series.length - 1; i >= 0; i--) {
          if (series[i] != null) { a = series[i] as number; break; }
        }
        if (a && a > 0) setStop((base - a).toFixed(2));
      }
    } catch {
      /* silent */
    }
    setAtrBusy(false);
  };

  const createAlert = async () => {
    if (!valid || !ticker.trim()) return;
    setCreating(true);
    setMsg(null);
    try {
      // Trigger when price reaches the planned entry. If we know the current
      // price, choose the side that will actually fire; else infer from stop.
      const above = current != null ? ent >= current : isLong;
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: ticker.trim().toUpperCase(),
          condition: above ? "PRICE_ABOVE" : "PRICE_BELOW",
          threshold: ent,
          notes: `Plan ${isLong ? "LONG" : "SHORT"} ${ticker.trim().toUpperCase()} — entry ${money(ent)}, stop ${money(stp)}, target ${money(tgt)}, R:R ${rr.toFixed(2)}, ${shares} sh (risk ${money(riskDollar)})`,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setMsg({ ok: true, text: `Entry alert set: notify when ${ticker.trim().toUpperCase()} hits ${money(ent)}. The full plan is in the alert note.` });
      } else {
        setMsg({ ok: false, text: json.error || "Failed to create alert" });
      }
    } catch {
      setMsg({ ok: false, text: "Could not reach the server" });
    }
    setCreating(false);
  };

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Flag sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography variant="h4" sx={{ fontWeight: 600, fontFamily: "var(--font-display)", color: "var(--ink)" }}>
            Trade plan
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Plan the trade, trade the plan: set entry, stop &amp; target, see the
          reward:risk and size, then arm an entry-trigger alert. Research, not advice.
        </Typography>
      </Box>
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 5 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Plan</Typography>
              <Box sx={{ display: "flex", gap: 1, mb: 2 }}>
                <TextField
                  size="small"
                  label="Ticker"
                  value={ticker}
                  onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === "Enter") loadPrice(); }}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 18, color: themeColors.gold }} /></InputAdornment> } }}
                />
                <Button variant="outlined" onClick={loadPrice} disabled={priceLoading}>
                  {priceLoading ? <CircularProgress size={18} /> : "Load price"}
                </Button>
              </Box>
              {current != null && (
                <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mb: 1 }}>
                  Current: <b style={{ color: themeColors.gold }}>{money(current)}</b> (live, matches broker)
                </Typography>
              )}
              <Grid container spacing={2}>
                <Grid size={6}><TextField fullWidth size="small" label="Entry" value={entry} onChange={(e) => setEntry(e.target.value.replace(/[^0-9.]/g, ""))} slotProps={{ input: { startAdornment: <InputAdornment position="start">{sign}</InputAdornment> } }} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Stop" value={stop} onChange={(e) => setStop(e.target.value.replace(/[^0-9.]/g, ""))} slotProps={{ input: { startAdornment: <InputAdornment position="start">{sign}</InputAdornment> } }} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Target" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ""))} slotProps={{ input: { startAdornment: <InputAdornment position="start">{sign}</InputAdornment> } }} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Account" value={account} onChange={(e) => setAccount(e.target.value.replace(/[^0-9.]/g, ""))} slotProps={{ input: { startAdornment: <InputAdornment position="start">{sign}</InputAdornment> } }} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Risk %" value={riskPct} onChange={(e) => setRiskPct(e.target.value.replace(/[^0-9.]/g, ""))} slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }} /></Grid>
              </Grid>
              <Box sx={{ display: "flex", gap: 1, mt: 2, flexWrap: "wrap" }}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={suggestStop}
                  disabled={atrBusy || (ent <= 0 && current == null)}
                  startIcon={atrBusy ? <CircularProgress size={14} /> : undefined}
                >
                  Stop: 1×ATR
                </Button>
                <Button size="small" variant="outlined" onClick={() => setRTarget(2)} disabled={riskPerShare <= 0}>
                  Target 2R
                </Button>
                <Button size="small" variant="outlined" onClick={() => setRTarget(3)} disabled={riskPerShare <= 0}>
                  Target 3R
                </Button>
              </Box>
              {ent > 0 && stp > 0 && tgt > 0 && !targetSane && (
                <MuiAlert severity="warning" sx={{ mt: 2 }}>
                  For a {isLong ? "long" : "short"} (stop {isLong ? "below" : "above"} entry), the target should be {isLong ? "above" : "below"} the entry.
                </MuiAlert>
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 7 }}>
          <Card>
            <CardContent>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>Setup</Typography>
                {ent > 0 && stp > 0 && (
                  <Chip label={isLong ? "Long" : "Short"} size="small" sx={{ fontWeight: 600, backgroundColor: "rgba(180, 214, 240,0.06)", color: themeColors.textSecondary }} />
                )}
                {rr > 0 && (
                  <Chip
                    label={`R:R ${rr.toFixed(2)}`}
                    size="small"
                    sx={{ fontWeight: 600, backgroundColor: rr >= 2 ? "rgba(110, 224, 196,0.15)" : "rgba(242, 196, 107,0.15)", color: rr >= 2 ? themeColors.success : "#f2c46b" }}
                  />
                )}
              </Box>
              {valid ? (
                <>
                  <Grid container spacing={2.5}>
                    <Grid size={4}><Stat label="Shares" value={String(shares)} color={themeColors.gold} /></Grid>
                    <Grid size={4}><Stat label="Position" value={money(positionSize)} /></Grid>
                    <Grid size={4}><Stat label="Risk" value={money(riskDollar)} color={themeColors.error} /></Grid>
                    <Grid size={4}><Stat label="Reward:Risk" value={`${rr.toFixed(2)} : 1`} color={rr >= 2 ? themeColors.success : undefined} /></Grid>
                    <Grid size={4}><Stat label="Risk / share" value={money(riskPerShare)} /></Grid>
                    <Grid size={4}><Stat label="Reward / share" value={money(rewardPerShare)} color={themeColors.success} /></Grid>
                  </Grid>
                  <Typography
                    sx={{
                      mt: 1.5,
                      fontWeight: 600,
                      fontSize: "0.9rem",
                      color: rr >= 2 ? themeColors.success : rr >= 1 ? "#f2c46b" : themeColors.error,
                    }}
                  >
                    {rr >= 2
                      ? `Reward:risk ${rr.toFixed(2)} — good (the playbook's ≥2R minimum).`
                      : rr >= 1
                        ? `Reward:risk ${rr.toFixed(2)} — thin; below the 2R the playbook wants. Tighten the entry or widen the target.`
                        : `Reward:risk ${rr.toFixed(2)} — poor; risking more than the target offers. Re-plan or skip.`}
                  </Typography>
                  <Button
                    variant="contained"
                    startIcon={creating ? <CircularProgress size={16} color="inherit" /> : <NotificationsActive />}
                    onClick={createAlert}
                    disabled={creating || !targetSane}
                    sx={{ mt: 3 }}
                  >
                    Arm entry-trigger alert at {money(ent)}
                  </Button>
                  {msg && (
                    <MuiAlert severity={msg.ok ? "success" : "warning"} sx={{ mt: 2 }} onClose={() => setMsg(null)}>
                      {msg.text}
                    </MuiAlert>
                  )}
                  <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mt: 2 }}>
                    The alert fires when price reaches your entry; the full plan
                    (stop/target/R:R/size) is saved in its note. Manage it on the
                    Alerts page. Sizing only — slippage and gaps can exceed modelled risk.
                  </Typography>
                </>
              ) : (
                <Typography sx={{ color: themeColors.textMuted, py: 4 }}>
                  Enter a ticker, entry, stop and target to size the trade and arm an alert.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </>
  );
}
