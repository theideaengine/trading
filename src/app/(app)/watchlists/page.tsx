"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Chip,
  CircularProgress,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  ToggleButtonGroup,
  ToggleButton,
  Snackbar,
  Alert,
  Tooltip,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  Add,
  Delete,
  BookmarkBorder,
  NotificationsActive,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { useUpcomingEarnings } from "@/lib/useUpcomingEarnings";
import EarningsBadge from "@/components/ui/EarningsBadge";
import { formatPrice } from "@/lib/formatCurrency";

interface WatchlistItem {
  id: string;
  ticker: string;
  notes: string | null;
  targetPrice: number | null;
  addedAt: string;
  currentPrice: number | null;
  currency?: string | null;
  change: number;
  changePercent: number;
  targetProximity: number | null;
  targetZone: "buy" | "approaching" | "above" | null;
}
interface Watchlist {
  id: string;
  name: string;
  items: WatchlistItem[];
  createdAt: string;
}

type SortMode = "default" | "target";

export default function WatchlistsPage() {
  const router = useRouter();
  const earningsMap = useUpcomingEarnings();
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [addItemOpen, setAddItemOpen] = useState<string | null>(null);
  const [newTicker, setNewTicker] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("default");
  const [alerts, setAlerts] = useState<string[]>([]);
  const [snackbar, setSnackbar] = useState<{
    open: boolean;
    message: string;
    severity: "success" | "error";
  }>({ open: false, message: "", severity: "success" });

  const loadAlerts = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const tickers = json.data.map((a: { ticker: string }) => a.ticker);
        setAlerts(tickers);
      }
    } catch {
      /* silent */
    }
  }, []);

  const handleCreateAlert = async (item: WatchlistItem) => {
    if (!item.targetPrice || item.currentPrice === null) return;
    const condition =
      item.currentPrice < item.targetPrice ? "PRICE_ABOVE" : "PRICE_BELOW";
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: window.location.origin,
        },
        body: JSON.stringify({
          ticker: item.ticker,
          condition,
          threshold: item.targetPrice,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSnackbar({
          open: true,
          message: `Alert created for ${item.ticker} at ${formatPrice(item.targetPrice ?? 0, item.currency)}`,
          severity: "success",
        });
        setAlerts((prev) => [...prev, item.ticker]);
      } else {
        setSnackbar({
          open: true,
          message: json.error || "Failed to create alert",
          severity: "error",
        });
      }
    } catch {
      setSnackbar({
        open: true,
        message: "Network error creating alert",
        severity: "error",
      });
    }
  };

  const loadWatchlists = useCallback(async () => {
    try {
      const res = await fetch("/api/watchlists/live");
      const json = await res.json();
      if (json.success) setWatchlists(json.data);
    } catch {
      /* silent */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadWatchlists();
    loadAlerts();
  }, [loadWatchlists, loadAlerts]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await fetch("/api/watchlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName }),
    });
    setNewName("");
    setCreateOpen(false);
    loadWatchlists();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/watchlists/${id}`, { method: "DELETE" });
    loadWatchlists();
  };

  const handleAddItem = async () => {
    if (!addItemOpen || !newTicker.trim()) return;
    await fetch(`/api/watchlists/${addItemOpen}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ticker: newTicker.toUpperCase(),
        notes: newNotes || undefined,
        targetPrice: newTarget ? parseFloat(newTarget) : undefined,
      }),
    });
    setNewTicker("");
    setNewNotes("");
    setNewTarget("");
    setAddItemOpen(null);
    loadWatchlists();
  };

  const handleRemoveItem = async (watchlistId: string, itemId: string) => {
    await fetch(`/api/watchlists/${watchlistId}/items`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId }),
    });
    loadWatchlists();
  };

  const sortItems = (items: WatchlistItem[]) => {
    if (sortMode === "target") {
      return [...items].sort((a, b) => {
        if (a.targetProximity === null) return 1;
        if (b.targetProximity === null) return -1;
        return a.targetProximity - b.targetProximity;
      });
    }
    return items;
  };

  const targetChipColor = (zone: WatchlistItem["targetZone"]) => {
    switch (zone) {
      case "buy":
        return {
          backgroundColor: "rgba(255, 138, 102, 0.2)",
          color: themeColors.gold,
        };
      case "approaching":
        return {
          backgroundColor: "rgba(110, 224, 196,0.15)",
          color: themeColors.success,
        };
      case "above":
        return {
          backgroundColor: "rgba(255, 133, 147,0.15)",
          color: themeColors.error,
        };
      default:
        return {};
    }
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
            Watchlists
          </Typography>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Track stocks you&apos;re interested in
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 2, alignItems: "center" }}>
          <ToggleButtonGroup
            size="small"
            value={sortMode}
            exclusive
            onChange={(_, v) => v && setSortMode(v)}
          >
            <ToggleButton
              value="default"
              sx={{ px: 1.5, py: 0.3, fontSize: "0.75rem" }}
            >
              Default
            </ToggleButton>
            <ToggleButton
              value="target"
              sx={{ px: 1.5, py: 0.3, fontSize: "0.75rem" }}
            >
              Closest to Target
            </ToggleButton>
          </ToggleButtonGroup>
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={() => setCreateOpen(true)}
          >
            New watchlist
          </Button>
        </Box>
      </Box>
      <Grid container spacing={3}>
        {watchlists.map((wl) => (
          <Grid key={wl.id} size={{ xs: 12, md: 6 }}>
            <Card>
              <CardContent>
                <Box
                  sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    mb: 2,
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <BookmarkBorder sx={{ color: themeColors.gold }} />
                    <Typography variant="h6" sx={{ fontWeight: 600 }}>
                      {wl.name}
                    </Typography>
                    <Chip label={`${wl.items.length} stocks`} size="small" />
                  </Box>
                  <Box>
                    <Button size="small" onClick={() => setAddItemOpen(wl.id)}>
                      + Add
                    </Button>
                    <IconButton
                      size="small"
                      onClick={() => handleDelete(wl.id)}
                      sx={{ color: themeColors.error }}
                    >
                      <Delete fontSize="small" />
                    </IconButton>
                  </Box>
                </Box>
                <List dense disablePadding>
                  {sortItems(wl.items).map((item) => (
                    <ListItem
                      key={item.id}
                      disableGutters
                      sx={{
                        py: 0.5,
                        cursor: "pointer",
                        "&:hover": { backgroundColor: "rgba(255, 138, 102, 0.05)" },
                        borderRadius: 1,
                      }}
                      onClick={() => router.push(`/stock/${item.ticker}`)}
                    >
                      <ListItemText
                        primary={
                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            <Typography
                              sx={{ fontWeight: 600, color: themeColors.gold }}
                            >
                              {item.ticker}
                            </Typography>
                            <EarningsBadge earning={earningsMap.get(item.ticker)} />
                            {item.currentPrice !== null && (
                              <>
                                <Typography
                                  variant="body2"
                                  sx={{ fontWeight: 500 }}
                                >
                                  {formatPrice(item.currentPrice, item.currency)}
                                </Typography>
                                <Typography
                                  variant="caption"
                                  sx={{
                                    color:
                                      item.changePercent >= 0
                                        ? themeColors.success
                                        : themeColors.error,
                                    fontWeight: 600,
                                  }}
                                >
                                  {item.changePercent >= 0 ? "+" : ""}
                                  {item.changePercent.toFixed(2)}%
                                </Typography>
                              </>
                            )}
                          </Box>
                        }
                        secondary={
                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                              mt: 0.3,
                            }}
                          >
                            {item.notes && (
                              <Typography
                                variant="caption"
                                sx={{ color: themeColors.textMuted }}
                              >
                                {item.notes}
                              </Typography>
                            )}
                            {item.targetPrice && (
                              <>
                                <Chip
                                  label={`Target: ${formatPrice(item.targetPrice, item.currency)}${item.targetZone === "buy" ? " (BUY)" : item.targetZone === "approaching" ? " (Near)" : ""}`}
                                  size="small"
                                  sx={{
                                    fontSize: "0.75rem",
                                    ...targetChipColor(item.targetZone),
                                  }}
                                />
                                <Tooltip
                                  title={
                                    alerts.includes(item.ticker)
                                      ? "Alert exists"
                                      : "Create price alert"
                                  }
                                >
                                  <span>
                                    <IconButton
                                      size="small"
                                      disabled={alerts.includes(item.ticker)}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCreateAlert(item);
                                      }}
                                      sx={{
                                        p: 0.3,
                                        color: alerts.includes(item.ticker)
                                          ? themeColors.textMuted
                                          : themeColors.gold,
                                      }}
                                    >
                                      <NotificationsActive
                                        sx={{ fontSize: "1rem" }}
                                      />
                                    </IconButton>
                                  </span>
                                </Tooltip>
                              </>
                            )}
                          </Box>
                        }
                      />
                      <ListItemSecondaryAction>
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveItem(wl.id, item.id);
                          }}
                        >
                          <Delete
                            fontSize="small"
                            sx={{ color: themeColors.textMuted }}
                          />
                        </IconButton>
                      </ListItemSecondaryAction>
                    </ListItem>
                  ))}
                  {wl.items.length === 0 && (
                    <Typography
                      variant="body2"
                      sx={{
                        color: themeColors.textMuted,
                        py: 2,
                        textAlign: "center",
                      }}
                    >
                      No stocks yet. Click + Add to start tracking.
                    </Typography>
                  )}
                </List>
              </CardContent>
            </Card>
          </Grid>
        ))}
        {watchlists.length === 0 && (
          <Grid size={12}>
            <Box sx={{ textAlign: "center", py: 8 }}>
              <BookmarkBorder
                sx={{ fontSize: 48, color: themeColors.textMuted, mb: 2 }}
              />
              <Typography variant="h6" sx={{ color: themeColors.textMuted }}>
                No watchlists yet
              </Typography>
              <Button
                variant="contained"
                sx={{ mt: 2 }}
                onClick={() => setCreateOpen(true)}
              >
                Create Your First Watchlist
              </Button>
            </Box>
          </Grid>
        )}
      </Grid>
      {/* Create Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        slotProps={{
          paper: {
            sx: {
              backgroundColor: "#143650",
            },
          }
        }}
      >
        <DialogTitle>New watchlist</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            label="Watchlist Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Tech Giants"
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleCreate}>
            Create
          </Button>
        </DialogActions>
      </Dialog>
      {/* Add Item Dialog */}
      <Dialog
        open={!!addItemOpen}
        onClose={() => setAddItemOpen(null)}
        slotProps={{
          paper: {
            sx: {
              backgroundColor: "#143650",
            },
          }
        }}
      >
        <DialogTitle>Add Stock</DialogTitle>
        <DialogContent
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            pt: "8px !important",
          }}
        >
          <TextField
            autoFocus
            fullWidth
            label="Ticker"
            value={newTicker}
            onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
            placeholder="e.g. AAPL"
          />
          <TextField
            fullWidth
            label="Notes (optional)"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
          />
          <TextField
            fullWidth
            label="Target Price (optional)"
            type="number"
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddItemOpen(null)}>Cancel</Button>
          <Button variant="contained" onClick={handleAddItem}>
            Add
          </Button>
        </DialogActions>
      </Dialog>
      {/* Alert Snackbar */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
          severity={snackbar.severity}
          variant="filled"
          sx={{ width: "100%" }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </>
  );
}
