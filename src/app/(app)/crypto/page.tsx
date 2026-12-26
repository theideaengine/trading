"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Typography,
  TextField,
  Chip,
  Card,
  CardContent,
  ToggleButtonGroup,
  ToggleButton,
  CircularProgress,
} from "@mui/material";
import CryptoChart from "@/components/charts/CryptoChart";
import { themeColors } from "@/lib/theme-constants";
import type {
  CryptoBar,
  CryptoDepth,
  CryptoTrade,
  CryptoTicker,
} from "@/lib/services/crypto";

const QUICK = [
  "BTC",
  "ETH",
  "SOL",
  "BNB",
  "XRP",
  "DOGE",
  "ADA",
  "AVAX",
  "LINK",
  "TON",
];
// Matches the server cache (TTL.CRYPTO = 8s) — polling faster only returns
// identical cached payloads.
const POLL_MS = 8000;

interface DeskData {
  symbol: string;
  ticker: CryptoTicker;
  depth: CryptoDepth | null;
  trades: CryptoTrade[];
  bars: CryptoBar[];
}

const fmtPrice = (n: number) =>
  n >= 1000
    ? n.toLocaleString("en-GB", { maximumFractionDigits: 2 })
    : n >= 1
      ? n.toFixed(2)
      : n.toPrecision(4);
const fmtQty = (n: number) =>
  n.toLocaleString("en-GB", { maximumFractionDigits: 4 });
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString("en-GB");

function BookRow({
  price,
  qty,
  maxQty,
  side,
}: {
  price: number;
  qty: number;
  maxQty: number;
  side: "ask" | "bid";
}) {
  const pct = Math.min(100, (qty / maxQty) * 100);
  const c = side === "ask" ? themeColors.error : themeColors.success;
  const bg = side === "ask" ? "rgba(255, 133, 147,0.08)" : "rgba(110, 224, 196,0.08)";
  return (
    <Box
      sx={{
        position: "relative",
        display: "flex",
        justifyContent: "space-between",
        py: 0.2,
      }}
    >
      <Box
        sx={{
          position: "absolute",
          right: 0,
          top: 0,
          bottom: 0,
          width: `${pct}%`,
          bgcolor: bg,
          borderRadius: 0.5,
        }}
      />
      <Typography sx={{ position: "relative", fontSize: "0.75rem", color: c }}>
        {fmtPrice(price)}
      </Typography>
      <Typography
        sx={{
          position: "relative",
          fontSize: "0.75rem",
          color: themeColors.textSecondary,
        }}
      >
        {fmtQty(qty)}
      </Typography>
    </Box>
  );
}

export default function CryptoDeskPage() {
  const [symbol, setSymbol] = useState("BTC");
  const [input, setInput] = useState("");
  const [data, setData] = useState<DeskData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (sym: string, alive: () => boolean) => {
    try {
      const res = await fetch(
        `/api/crypto/desk?symbol=${encodeURIComponent(sym)}`,
      );
      const json = await res.json();
      if (!alive()) return;
      if (json.success) {
        setData(json.data);
        setError(null);
      } else {
        setError(json.error || "Failed to load");
      }
    } catch {
      if (alive()) setError("Could not reach the server");
    } finally {
      if (alive()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let on = true;
    const alive = () => on;
    setLoading(true);
    setData(null);
    load(symbol, alive);
    const id = setInterval(() => load(symbol, alive), POLL_MS);
    return () => {
      on = false;
      clearInterval(id);
    };
  }, [symbol, load]);

  const submit = () => {
    const s = input
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (s) setSymbol(s);
    setInput("");
  };

  const t = data?.ticker;
  const up = (t?.changePercent ?? 0) >= 0;

  const asks = data?.depth?.asks.slice(0, 12) ?? [];
  const bids = data?.depth?.bids.slice(0, 12) ?? [];
  const maxQty = Math.max(1, ...asks.map((a) => a[1]), ...bids.map((b) => b[1]));
  const spread = asks.length && bids.length ? asks[0][0] - bids[0][0] : null;

  return (
    <>
      <Typography
        variant="h4"
        sx={{
          fontFamily: "var(--font-display)",
          fontWeight: 600,
          color: themeColors.ink,
          mb: 0.5,
        }}
      >
        Crypto Desk
      </Typography>
      <Typography sx={{ color: themeColors.textMuted, mb: 2 }}>
        Live order book, time &amp; sales and a 1-minute chart — Binance,
        real-time. Research only.
      </Typography>

      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          gap: 1,
          alignItems: "center",
          mb: 2,
        }}
      >
        <ToggleButtonGroup
          value={QUICK.includes(symbol) ? symbol : null}
          exclusive
          size="small"
          onChange={(_, v) => v && setSymbol(v)}
        >
          {QUICK.map((s) => (
            <ToggleButton
              key={s}
              value={s}
              sx={{ px: 1.25, py: 0.3, fontSize: "0.75rem" }}
            >
              {s}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <TextField
          size="small"
          placeholder="Symbol…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          sx={{ width: 130 }}
        />
      </Box>

      {loading && !data ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress />
        </Box>
      ) : error && !data ? (
        <Typography sx={{ color: themeColors.error }}>{error}</Typography>
      ) : t ? (
        <>
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "baseline",
              gap: 2,
              mb: 2,
            }}
          >
            <Typography
              variant="h5"
              sx={{ fontWeight: 600, color: themeColors.ink }}
            >
              {data?.symbol}/USDT
            </Typography>
            <Typography
              variant="h5"
              sx={{
                fontWeight: 600,
                color: up ? themeColors.success : themeColors.error,
              }}
            >
              ${fmtPrice(t.lastPrice)}
            </Typography>
            <Chip
              label={`${up ? "+" : ""}${t.changePercent.toFixed(2)}%`}
              size="small"
              sx={{
                bgcolor: up ? "rgba(110, 224, 196,0.12)" : "rgba(255, 133, 147,0.12)",
                color: up ? themeColors.success : themeColors.error,
                fontWeight: 600,
              }}
            />
            <Typography sx={{ color: themeColors.textMuted }}>
              24h Vol ${(t.quoteVolume / 1e6).toFixed(1)}M ·{" "}
              {t.trades.toLocaleString()} trades
            </Typography>
          </Box>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "1.4fr 1fr 1fr" },
              gap: 2,
            }}
          >
            <Card>
              <CardContent>
                <Typography
                  sx={{ fontWeight: 600, color: themeColors.ink, mb: 1 }}
                >
                  1-Minute Chart
                </Typography>
                {data && data.bars.length > 0 ? (
                  <CryptoChart bars={data.bars} />
                ) : (
                  <Typography sx={{ color: themeColors.textMuted }}>
                    No bars.
                  </Typography>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Typography
                  sx={{ fontWeight: 600, color: themeColors.ink, mb: 1 }}
                >
                  Order Book
                </Typography>
                <Box sx={{ fontSize: "0.75rem" }}>
                  {asks
                    .slice()
                    .reverse()
                    .map((a, i) => (
                      <BookRow
                        key={`a${i}`}
                        price={a[0]}
                        qty={a[1]}
                        maxQty={maxQty}
                        side="ask"
                      />
                    ))}
                  <Box
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      py: 0.6,
                      my: 0.4,
                      borderTop: `1px solid ${themeColors.line}`,
                      borderBottom: `1px solid ${themeColors.line}`,
                    }}
                  >
                    <Typography
                      sx={{
                        fontWeight: 600,
                        fontSize: "0.8rem",
                        color: themeColors.ink,
                      }}
                    >
                      {asks.length ? `$${fmtPrice(asks[0][0])}` : "—"}
                    </Typography>
                    <Typography
                      sx={{ fontSize: "0.75rem", color: themeColors.textMuted }}
                    >
                      spread {spread != null ? fmtPrice(spread) : "—"}
                    </Typography>
                  </Box>
                  {bids.map((b, i) => (
                    <BookRow
                      key={`b${i}`}
                      price={b[0]}
                      qty={b[1]}
                      maxQty={maxQty}
                      side="bid"
                    />
                  ))}
                </Box>
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Typography
                  sx={{ fontWeight: 600, color: themeColors.ink, mb: 1 }}
                >
                  Time &amp; Sales
                </Typography>
                <Box
                  sx={{
                    fontSize: "0.75rem",
                    maxHeight: 360,
                    overflowY: "auto",
                  }}
                >
                  {(data?.trades ?? []).map((tr) => (
                    <Box
                      key={tr.id}
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        py: 0.25,
                      }}
                    >
                      <Typography
                        sx={{
                          fontSize: "0.75rem",
                          color: tr.buyerMaker
                            ? themeColors.error
                            : themeColors.success,
                          minWidth: 80,
                        }}
                      >
                        {fmtPrice(tr.price)}
                      </Typography>
                      <Typography
                        sx={{
                          fontSize: "0.75rem",
                          color: themeColors.textSecondary,
                        }}
                      >
                        {fmtQty(tr.qty)}
                      </Typography>
                      <Typography
                        sx={{
                          fontSize: "0.75rem",
                          color: themeColors.textMuted,
                        }}
                      >
                        {fmtTime(tr.time)}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              </CardContent>
            </Card>
          </Box>
        </>
      ) : (
        <Typography sx={{ color: themeColors.textMuted }}>No data.</Typography>
      )}
    </>
  );
}
