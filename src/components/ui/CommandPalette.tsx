"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  TextField,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  InputAdornment,
  CircularProgress,
  Box,
  Typography,
  Chip,
} from "@mui/material";
import { Search, ArrowForward } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { NAV_ROUTES } from "@/lib/nav";

interface TickerResult {
  ticker: string;
  name: string;
  exchange: string;
  type: string;
}

type Item =
  | { kind: "page"; label: string; path: string; group: string }
  | { kind: "ticker"; ticker: string; name: string; exchange: string };

export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [tickers, setTickers] = useState<TickerResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);

  // Global hotkey: ⌘K / Ctrl-K toggles.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Local page matches (instant).
  const pages = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return NAV_ROUTES;
    return NAV_ROUTES.filter(
      (r) =>
        r.label.toLowerCase().includes(term) ||
        r.path.toLowerCase().includes(term) ||
        r.group.toLowerCase().includes(term),
    );
  }, [q]);

  // Debounced ticker search (only when there's a query).
  useEffect(() => {
    if (!q.trim()) {
      setTickers([]);
      return;
    }
    const id = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/stocks/search?q=${encodeURIComponent(q)}`,
        );
        const json = await res.json();
        if (json.success) setTickers(json.data || []);
      } catch {
        /* silent */
      }
      setLoading(false);
    }, 250);
    return () => clearTimeout(id);
  }, [q]);

  const items: Item[] = useMemo(
    () => [
      ...pages.map((p) => ({ kind: "page" as const, ...p })),
      ...tickers.map((t) => ({
        kind: "ticker" as const,
        ticker: t.ticker,
        name: t.name,
        exchange: t.exchange,
      })),
    ],
    [pages, tickers],
  );

  // Keep the active index in range as the result set changes.
  useEffect(() => {
    setActive(0);
  }, [q, tickers]);

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setTickers([]);
    setActive(0);
  }, []);

  const activate = useCallback(
    (item: Item | undefined) => {
      if (!item) return;
      close();
      if (item.kind === "page") router.push(item.path);
      else router.push(`/stock/${item.ticker.toUpperCase()}`);
    },
    [close, router],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      activate(items[active]);
    } else if (e.key === "Escape") {
      close();
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          sx: { position: "absolute", top: 80, m: 0, borderRadius: 3 },
        }
      }}
    >
      <TextField
        autoFocus
        fullWidth
        placeholder="Jump to a page or search a ticker — Scanner, AAPL, BTC…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKeyDown}
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Search sx={{ color: themeColors.textMuted }} />
              </InputAdornment>
            ),
            endAdornment: loading ? (
              <InputAdornment position="end">
                <CircularProgress size={16} />
              </InputAdornment>
            ) : null,
          },
        }}
        sx={{ p: 1.5 }}
      />
      <Box sx={{ maxHeight: 380, overflowY: "auto", pb: 1 }}>
        {pages.length > 0 && (
          <List dense sx={{ py: 0 }}>
            <ListSubheader
              disableSticky
              sx={{
                bgcolor: "transparent",
                color: themeColors.textMuted,
                fontSize: "0.8125rem",
                fontWeight: 600,
                lineHeight: 2,
              }}
            >
              Pages
            </ListSubheader>
            {pages.map((p, i) => (
              <ListItemButton
                key={p.path}
                selected={active === i}
                onClick={() => activate({ kind: "page", ...p })}
                onMouseEnter={() => setActive(i)}
              >
                <ArrowForward
                  sx={{ fontSize: 16, mr: 1, color: themeColors.textMuted }}
                />
                <ListItemText
                  primary={
                    <Typography sx={{ fontWeight: 600, color: themeColors.ink }}>
                      {p.label}
                    </Typography>
                  }
                />
                <Chip
                  label={p.group}
                  size="small"
                  sx={{
                    fontSize: 12,
                    height: 18,
                    color: themeColors.textMuted,
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        )}

        {tickers.length > 0 && (
          <List dense sx={{ py: 0 }}>
            <ListSubheader
              disableSticky
              sx={{
                bgcolor: "transparent",
                color: themeColors.textMuted,
                fontSize: "0.8125rem",
                fontWeight: 600,
                lineHeight: 2,
              }}
            >
              Tickers
            </ListSubheader>
            {tickers.map((r, j) => {
              const idx = pages.length + j;
              return (
                <ListItemButton
                  key={r.ticker}
                  selected={active === idx}
                  onClick={() =>
                    activate({
                      kind: "ticker",
                      ticker: r.ticker,
                      name: r.name,
                      exchange: r.exchange,
                    })
                  }
                  onMouseEnter={() => setActive(idx)}
                >
                  <ListItemText
                    primary={
                      <Box
                        sx={{ display: "flex", alignItems: "center", gap: 1 }}
                      >
                        <Typography
                          sx={{ fontWeight: 600, color: themeColors.clay }}
                        >
                          {r.ticker}
                        </Typography>
                        <Typography
                          variant="body2"
                          sx={{
                            color: themeColors.textSecondary,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {r.name}
                        </Typography>
                      </Box>
                    }
                  />
                  {r.exchange && (
                    <Chip
                      label={r.exchange}
                      size="small"
                      sx={{
                        fontSize: 12,
                        height: 18,
                        color: themeColors.textMuted,
                      }}
                    />
                  )}
                </ListItemButton>
              );
            })}
          </List>
        )}

        {q.trim() && !loading && items.length === 0 && (
          <Typography
            variant="body2"
            sx={{ p: 2, pt: 1, color: themeColors.textMuted }}
          >
            No pages or tickers match “{q}”.
          </Typography>
        )}
      </Box>
      <Box
        sx={{
          px: 2,
          py: 0.75,
          borderTop: `1px solid ${themeColors.line}`,
          color: themeColors.textMuted,
          fontSize: "0.75rem",
        }}
      >
        ↑↓ navigate · ↵ open · esc close
      </Box>
    </Dialog>
  );
}
