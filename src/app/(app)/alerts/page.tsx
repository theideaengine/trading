"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Switch,
  FormControlLabel,
  IconButton,
  Tooltip,
  Alert as MuiAlert,
} from "@mui/material";
import {
  NotificationsActive,
  Add,
  Delete,
  PlayArrow,
  Pause,
  CheckCircle,
  RadioButtonUnchecked,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { formatPrice } from "@/lib/formatCurrency";
import { valueAlertHold } from "@/lib/services/overview";
import { useBaseCurrency } from "@/components/ui/BaseCurrency";

interface Alert {
  id: string;
  ticker: string;
  condition: string;
  threshold: number;
  isActive: boolean;
  triggered: boolean;
  triggeredAt: string | null;
  lastCheckedAt: string | null;
  cooldownMinutes: number;
  notifyTelegram: boolean;
  notifyInApp: boolean;
  notes: string | null;
  createdAt: string;
}

const CONDITIONS = [
  { value: "PRICE_ABOVE", label: "Price Above" },
  { value: "PRICE_BELOW", label: "Price Below" },
  { value: "PCT_CHANGE_UP", label: "Daily % Change Up" },
  { value: "PCT_CHANGE_DOWN", label: "Daily % Change Down" },
  { value: "PORTFOLIO_VALUE_ABOVE", label: "Portfolio Value Above" },
  { value: "PORTFOLIO_VALUE_BELOW", label: "Portfolio Value Below" },
  { value: "EARNINGS_IN_DAYS", label: "Earnings Within N Days" },
];

const COOLDOWNS = [
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
  { value: 240, label: "4 hours" },
  { value: 720, label: "12 hours" },
  { value: 1440, label: "24 hours" },
];

function conditionLabel(condition: string): string {
  return CONDITIONS.find((c) => c.value === condition)?.label || condition;
}

function statusChip(alert: Alert) {
  if (!alert.isActive) {
    return (
      <Chip
        label="Paused"
        size="small"
        sx={{
          backgroundColor: "rgba(157, 177, 194,0.2)",
          color: themeColors.textMuted,
        }}
      />
    );
  }
  if (alert.triggered) {
    return (
      <Chip
        label="Triggered"
        size="small"
        sx={{
          backgroundColor: "rgba(255, 138, 102, 0.2)",
          color: themeColors.gold,
        }}
      />
    );
  }
  return (
    <Chip
      label="Active"
      size="small"
      sx={{
        backgroundColor: "rgba(110, 224, 196,0.2)",
        color: themeColors.success,
      }}
    />
  );
}

const HOUR_MS = 60 * 60 * 1000;

/** "12 min ago" / "3 h ago" / "2 d ago"; never checked → "never". */
function agoLabel(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / (24 * 60))} d ago`;
}

/** Alert checks run every 15 min, so a newest lastCheckedAt
 * older than an hour means the checks have stopped. Only active alerts are
 * checked, so paused-only lists never warn; a list where nothing was ever
 * checked warns once its oldest active alert is an hour old. */
function checksStoppedReason(alerts: Alert[], now = Date.now()): string | null {
  const active = alerts.filter((a) => a.isActive);
  if (!active.length) return null;
  const checked = alerts.map((a) => a.lastCheckedAt).filter((d): d is string => !!d);
  if (checked.length) {
    const newest = Math.max(...checked.map((d) => new Date(d).getTime()));
    return now - newest > HOUR_MS ? `last check ${agoLabel(new Date(newest).toISOString(), now)}` : null;
  }
  const oldest = Math.min(...active.map((a) => new Date(a.createdAt).getTime()));
  return now - oldest > HOUR_MS ? "no alert has ever been checked" : null;
}

/** A price alert is in the share's own currency (no sign); a portfolio alert in the base currency. */
function formatThreshold(condition: string, threshold: number, baseCurrency: string): string {
  if (condition.startsWith("PCT_")) return `${threshold}%`;
  if (condition === "EARNINGS_IN_DAYS") return `≤ ${threshold} day${threshold === 1 ? "" : "s"}`;
  return formatPrice(threshold, condition.startsWith("PORTFOLIO_") ? baseCurrency : null);
}

export default function AlertsPage() {
  const baseCurrency = useBaseCurrency();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  // Why the portfolio value alerts are on hold, when they are.
  const [hold, setHold] = useState<string | null>(null);
  const watchesValue = alerts.some((a) => a.condition.startsWith("PORTFOLIO_"));
  useEffect(() => {
    if (!watchesValue) return;
    fetch("/api/portfolio/live")
      .then((r) => r.json())
      .then((j) => setHold(j?.success ? valueAlertHold(j.data.portfolios) : null))
      .catch(() => setHold(null));
  }, [watchesValue]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  // Form state
  const [ticker, setTicker] = useState("");
  const [condition, setCondition] = useState("PRICE_ABOVE");
  const [threshold, setThreshold] = useState("");
  const [cooldown, setCooldown] = useState(60);
  const [notifyTelegram, setNotifyTelegram] = useState(true);
  const [notes, setNotes] = useState("");
  const [creating, setCreating] = useState(false);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts");
      const json = await res.json();
      if (json.success) setAlerts(json.data);
    } catch {
      /* silent */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleCreate = async () => {
    if (!ticker || !threshold) return;
    setCreating(true);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: ticker.toUpperCase(),
          condition,
          threshold: parseFloat(threshold),
          cooldownMinutes: cooldown,
          notifyTelegram,
          notes: notes || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setCreateOpen(false);
        resetForm();
        loadAlerts();
      }
    } catch {
      /* silent */
    }
    setCreating(false);
  };

  const handleToggle = async (alert: Alert) => {
    try {
      await fetch(`/api/alerts/${alert.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !alert.isActive }),
      });
      loadAlerts();
    } catch {
      /* silent */
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await fetch(`/api/alerts/${deleteId}`, { method: "DELETE" });
      setDeleteId(null);
      loadAlerts();
    } catch {
      /* silent */
    }
  };

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      await fetch("/api/alerts/check", { method: "POST" });
      loadAlerts();
    } catch {
      /* silent */
    }
    setChecking(false);
  };

  const resetForm = () => {
    setTicker("");
    setCondition("PRICE_ABOVE");
    setThreshold("");
    setCooldown(60);
    setNotifyTelegram(true);
    setNotes("");
  };

  if (loading) {
    return (
      <>
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress sx={{ color: themeColors.gold }} />
        </Box>
      </>
    );
  }

  const stopped = checksStoppedReason(alerts);

  return (
    <>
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
            Price Alerts
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Monitor stocks and get notified via Telegram
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button
            variant="outlined"
            onClick={handleCheckNow}
            disabled={checking}
            startIcon={
              checking ? <CircularProgress size={16} /> : <PlayArrow />
            }
          >
            Check Now
          </Button>
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={() => setCreateOpen(true)}
          >
            New Alert
          </Button>
        </Box>
      </Box>
      {stopped && (
        <MuiAlert severity="warning" sx={{ mb: 3 }}>
          Alert checks look stopped — {stopped}. Checks run when the dashboard is opened, or from your own scheduler through{" "}
          <code>/api/alerts/check</code>.
        </MuiAlert>
      )}
      {watchesValue && hold && (
        <MuiAlert severity="warning" sx={{ mb: 3 }}>
          Portfolio value alerts are on hold, because not everything can be valued. {hold}.
        </MuiAlert>
      )}
      {/* Summary */}
      <Box sx={{ display: "flex", gap: 2, mb: 3 }}>
        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography
              variant="caption"
              sx={{
                color: themeColors.textMuted,
              }}
            >
              Total Alerts
            </Typography>
            <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
              {alerts.length}
            </Typography>
          </CardContent>
        </Card>
        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography
              variant="caption"
              sx={{
                color: themeColors.textMuted,
              }}
            >
              Active
            </Typography>
            <Typography
              variant="h5"
              sx={{ fontWeight: 600, mt: 0.5, color: themeColors.success }}
            >
              {alerts.filter((a) => a.isActive && !a.triggered).length}
            </Typography>
          </CardContent>
        </Card>
        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography
              variant="caption"
              sx={{
                color: themeColors.textMuted,
              }}
            >
              Triggered
            </Typography>
            <Typography
              variant="h5"
              sx={{ fontWeight: 600, mt: 0.5, color: themeColors.gold }}
            >
              {alerts.filter((a) => a.triggered).length}
            </Typography>
          </CardContent>
        </Card>
      </Box>
      {/* Alerts Table */}
      {alerts.length > 0 ? (
        <Card>
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Status
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Ticker
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Condition
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="right"
                    >
                      Threshold
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Cooldown
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Telegram
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Last Triggered
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Last Checked
                    </TableCell>
                    <TableCell sx={{ color: themeColors.textMuted }}>
                      Notes
                    </TableCell>
                    <TableCell
                      sx={{ color: themeColors.textMuted }}
                      align="center"
                    >
                      Actions
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {alerts.map((alert) => (
                    <TableRow key={alert.id} hover>
                      <TableCell>{statusChip(alert)}</TableCell>
                      <TableCell>
                        <Typography
                          sx={{ fontWeight: 600, color: themeColors.gold }}
                        >
                          {alert.ticker}
                        </Typography>
                      </TableCell>
                      <TableCell>{conditionLabel(alert.condition)}</TableCell>
                      <TableCell align="right">
                        {formatThreshold(alert.condition, alert.threshold, baseCurrency)}
                      </TableCell>
                      <TableCell>
                        {COOLDOWNS.find(
                          (c) => c.value === alert.cooldownMinutes,
                        )?.label || `${alert.cooldownMinutes}m`}
                      </TableCell>
                      <TableCell>
                        {alert.notifyTelegram ? (
                          <CheckCircle
                            sx={{ fontSize: 18, color: themeColors.success }}
                          />
                        ) : (
                          <RadioButtonUnchecked
                            sx={{ fontSize: 18, color: themeColors.textMuted }}
                          />
                        )}
                      </TableCell>
                      <TableCell>
                        {alert.triggeredAt
                          ? new Date(alert.triggeredAt).toLocaleString()
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <Tooltip
                          title={
                            alert.lastCheckedAt
                              ? new Date(alert.lastCheckedAt).toLocaleString()
                              : "Not checked yet"
                          }
                        >
                          <Typography
                            variant="body2"
                            sx={{
                              whiteSpace: "nowrap",
                              color: alert.lastCheckedAt
                                ? themeColors.textSecondary
                                : themeColors.textMuted,
                            }}
                          >
                            {alert.lastCheckedAt
                              ? `checked ${agoLabel(alert.lastCheckedAt)}`
                              : "never"}
                          </Typography>
                        </Tooltip>
                      </TableCell>
                      <TableCell>
                        <Typography
                          variant="body2"
                          sx={{
                            color: themeColors.textSecondary,
                            maxWidth: 150,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {alert.notes || "—"}
                        </Typography>
                      </TableCell>
                      <TableCell align="center">
                        <Box
                          sx={{
                            display: "flex",
                            gap: 0.5,
                            justifyContent: "center",
                          }}
                        >
                          <Tooltip
                            title={alert.isActive ? "Pause" : "Activate"}
                          >
                            <IconButton
                              size="small"
                              onClick={() => handleToggle(alert)}
                              sx={{
                                color: alert.isActive
                                  ? themeColors.warning
                                  : themeColors.success,
                              }}
                            >
                              {alert.isActive ? <Pause /> : <PlayArrow />}
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete">
                            <IconButton
                              size="small"
                              onClick={() => setDeleteId(alert.id)}
                              sx={{ color: themeColors.error }}
                            >
                              <Delete />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      ) : (
        <Box sx={{ textAlign: "center", py: 8 }}>
          <NotificationsActive
            sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
          />
          <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
            No alerts configured
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: themeColors.textMuted, mb: 2 }}
          >
            Create price alerts to get notified via Telegram
          </Typography>
          <Button
            variant="contained"
            onClick={() => setCreateOpen(true)}
            startIcon={<Add />}
          >
            Create Alert
          </Button>
        </Box>
      )}
      {/* Create Alert Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        maxWidth="sm"
        fullWidth
        slotProps={{
          paper: {
            sx: {
              backgroundColor: "#143650",
            },
          }
        }}
      >
        <DialogTitle>New price alert</DialogTitle>
        <DialogContent
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            pt: "8px !important",
          }}
        >
          <TextField
            fullWidth
            label="Ticker"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            placeholder="e.g. AAPL"
            slotProps={{
              htmlInput: { style: { textTransform: "uppercase" } }
            }}
          />
          <FormControl fullWidth>
            <InputLabel>Condition</InputLabel>
            <Select
              value={condition}
              onChange={(e) => {
                setCondition(e.target.value);
                // Earnings reminders: once a day is enough.
                if (e.target.value === "EARNINGS_IN_DAYS") setCooldown(1440);
              }}
              label="Condition"
            >
              {CONDITIONS.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            fullWidth
            label={
              condition === "EARNINGS_IN_DAYS"
                ? "Days before earnings"
                : condition.startsWith("PCT_")
                  ? "Threshold (%)"
                  : "Threshold (price)"
            }
            type="number"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            placeholder={
              condition === "EARNINGS_IN_DAYS"
                ? "e.g. 3"
                : condition.startsWith("PCT_")
                  ? "e.g. 5"
                  : "e.g. 150.00"
            }
            helperText={
              condition === "EARNINGS_IN_DAYS"
                ? "Fires when the next report is 0 to N calendar days away (in the time zone set by APP_TIMEZONE, default UTC). ETFs and indices have no earnings and are skipped; Yahoo-estimated dates are marked."
                : undefined
            }
          />
          <FormControl fullWidth>
            <InputLabel>Cooldown</InputLabel>
            <Select
              value={cooldown}
              onChange={(e) => setCooldown(Number(e.target.value))}
              label="Cooldown"
            >
              {COOLDOWNS.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControlLabel
            control={
              <Switch
                checked={notifyTelegram}
                onChange={(e) => setNotifyTelegram(e.target.checked)}
                sx={{
                  "& .MuiSwitch-switchBase.Mui-checked": {
                    color: themeColors.gold,
                  },
                  "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": {
                    backgroundColor: themeColors.gold,
                  },
                }}
              />
            }
            label="Notify via Telegram"
          />
          <TextField
            fullWidth
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            multiline
            rows={2}
            placeholder="e.g. Buy if it dips below this"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleCreate}
            disabled={!ticker || !threshold || creating}
          >
            {creating ? <CircularProgress size={20} /> : "Create Alert"}
          </Button>
        </DialogActions>
      </Dialog>
      {/* Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        slotProps={{
          paper: {
            sx: {
              backgroundColor: "#143650",
            },
          }
        }}
      >
        <DialogTitle>Delete this alert?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            This will permanently delete this alert. This action cannot be
            undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteId(null)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleDelete}>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
