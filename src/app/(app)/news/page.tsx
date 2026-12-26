"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Link as MuiLink,
  Skeleton,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  Newspaper,
  Psychology,
  Refresh,
  Close,
  OpenInNew,
  BoltOutlined,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { safeLinkHref } from "@/lib/safeUrl";

interface Headline {
  title: string;
  link: string | null;
  source: string;
  publishedAt: string | null;
  ageMinutes: number | null;
  symbol: string | null;
  changePercent: number | null;
  rvol: number | null;
  score: number;
}
interface NewsFeed {
  generatedAt: string;
  breaking: Headline[];
  catalysts: Headline[];
}
interface SummaryResult {
  provider: "ai";
  model: string;
  summary: string;
  ms: number;
  error: boolean;
}

const ageLabel = (m: number | null) =>
  m == null ? "—" : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`;

function HeadlineCard({
  h,
  onAI,
}: {
  h: Headline;
  onAI: (h: Headline) => void;
}) {
  const up = (h.changePercent ?? 0) >= 0;
  return (
    <Card sx={{ mb: 1.25 }}>
      <CardContent>
        <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <MuiLink
              href={safeLinkHref(h.link)}
              target="_blank"
              rel="noopener noreferrer"
              underline="hover"
              sx={{
                color: themeColors.textPrimary,
                fontWeight: 600,
                fontSize: "0.95rem",
                display: "inline-flex",
                alignItems: "center",
                gap: 0.5,
                pointerEvents: h.link ? "auto" : "none",
              }}
            >
              {h.title}
              {h.link && <OpenInNew sx={{ fontSize: 14, opacity: 0.6 }} />}
            </MuiLink>
            <Box
              sx={{ display: "flex", gap: 0.75, mt: 0.75, flexWrap: "wrap", alignItems: "center" }}
            >
              <Chip
                label={h.source}
                size="small"
                sx={{ height: 20, fontSize: "0.75rem", bgcolor: "rgba(108, 201, 218,0.08)", color: themeColors.sea }}
              />
              <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
                {ageLabel(h.ageMinutes)}
              </Typography>
              {h.symbol && (
                <Chip
                  label={`${h.symbol}${h.changePercent != null ? ` ${up ? "+" : ""}${h.changePercent.toFixed(1)}%` : ""}`}
                  size="small"
                  sx={{
                    height: 20,
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    bgcolor: up ? "rgba(110, 224, 196,0.10)" : "rgba(255, 133, 147,0.10)",
                    color: up ? themeColors.success : themeColors.error,
                  }}
                />
              )}
              {h.rvol != null && h.rvol >= 2 && (
                <Chip
                  label={`RVOL ${h.rvol.toFixed(1)}×`}
                  size="small"
                  sx={{ height: 20, fontSize: "0.75rem", fontWeight: 600, bgcolor: "rgba(255, 138, 102,0.12)", color: themeColors.clay }}
                />
              )}
            </Box>
          </Box>
          <Tooltip title="AI read (opt-in, needs local AI)">
            <IconButton size="small" onClick={() => onAI(h)} sx={{ color: themeColors.clay }}>
              <Psychology sx={{ fontSize: 20 }} />
            </IconButton>
          </Tooltip>
        </Box>
      </CardContent>
    </Card>
  );
}

function ResultPane({ r }: { r: SummaryResult }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
        <Typography
          sx={{
            fontWeight: 600,
            color: themeColors.sea,
          }}
        >
          Local AI
        </Typography>
        <Chip label={r.model} size="small" sx={{ height: 18, fontSize: "0.75rem" }} />
        <Chip
          label={`${(r.ms / 1000).toFixed(1)}s`}
          size="small"
          sx={{ height: 18, fontSize: "0.75rem", bgcolor: "var(--raised)" }}
        />
      </Box>
      <Typography
        variant="body2"
        sx={{ whiteSpace: "pre-line", lineHeight: 1.6, color: r.error ? themeColors.error : themeColors.textPrimary }}
      >
        {r.summary}
      </Typography>
    </Box>
  );
}

export default function NewsPage() {
  const [feed, setFeed] = useState<NewsFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [assetClass, setAssetClass] = useState<"stock" | "crypto" | "all">("stock");

  const [dlgOpen, setDlgOpen] = useState(false);
  const [active, setActive] = useState<Headline | null>(null);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<SummaryResult[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/news/feed?assetClass=${assetClass}`);
      const json = await res.json();
      if (json.success) setFeed(json.data);
    } catch {
      /* silent */
    }
    setLoading(false);
  }, [assetClass]);

  useEffect(() => {
    load();
  }, [load]);

  const openAI = (h: Headline) => {
    setActive(h);
    setResults([]);
    setDlgOpen(true);
  };

  const runSummary = async () => {
    if (!active) return;
    setRunning(true);
    setResults([]);
    const providers: "ai"[] = ["ai"];
    try {
      const out = await Promise.all(
        providers.map(async (provider) => {
          const res = await fetch("/api/news/summarize", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              headline: active.title,
              symbol: active.symbol,
              provider,
            }),
          });
          const json = await res.json();
          return json.success
            ? (json.data as SummaryResult)
            : ({
                provider,
                model: provider,
                summary: json.error || "Failed.",
                ms: 0,
                error: true,
              } as SummaryResult);
        }),
      );
      setResults(out);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <Box sx={{ mb: 2 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Newspaper sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            News & Catalysts
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          Free news engine — RSS + movers, ranked by recency and move size.
          Zero tokens. The AI read is opt-in per headline (your own local AI, optional). X/FinTwit stays a manual link — its
          API isn&apos;t free.
        </Typography>
        <Box sx={{ display: "flex", gap: 1, mt: 1.5, flexWrap: "wrap" }}>
          <Button size="small" startIcon={<Refresh />} onClick={load} variant="outlined">
            Refresh
          </Button>
          <Button
            size="small"
            startIcon={<OpenInNew />}
            component="a"
            href="https://x.com/search?q=(%24SPY%20OR%20breaking%20OR%20halted)%20(filter%3Anews%20OR%20min_faves%3A50)&f=live"
            target="_blank"
            rel="noopener noreferrer"
            variant="text"
            sx={{ color: themeColors.sea }}
          >
            FinTwit on X (manual)
          </Button>
          {feed && (
            <Typography variant="caption" sx={{ color: themeColors.textMuted, alignSelf: "center" }}>
              updated {new Date(feed.generatedAt).toLocaleTimeString()}
            </Typography>
          )}
        </Box>
      </Box>

      {loading ? (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 6 }}>
            <Skeleton variant="rounded" height={320} sx={{ borderRadius: "var(--card-radius)" }} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <Skeleton variant="rounded" height={320} sx={{ borderRadius: "var(--card-radius)" }} />
          </Grid>
        </Grid>
      ) : (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 6 }}>
            <Typography
              sx={{ fontWeight: 600, mb: 1, display: "flex", alignItems: "center", gap: 0.5 }}
            >
              <BoltOutlined sx={{ fontSize: 18, color: themeColors.clay }} />
              Breaking & Macro
              <Typography component="span" variant="caption" sx={{ color: themeColors.textMuted, ml: 0.5 }}>
                news-first
              </Typography>
            </Typography>
            {feed && feed.breaking.length > 0 ? (
              feed.breaking.map((h, i) => <HeadlineCard key={i} h={h} onAI={openAI} />)
            ) : (
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                No market headlines fetched (feeds may be rate-limited from this
                host). The catalyst column still works.
              </Typography>
            )}
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
                mb: 1,
                flexWrap: "wrap",
              }}
            >
              <Typography sx={{ fontWeight: 600 }}>
                Movers & Catalysts
                <Typography component="span" variant="caption" sx={{ color: themeColors.textMuted, ml: 0.5 }}>
                  what&apos;s moving + why
                </Typography>
              </Typography>
              <ToggleButtonGroup
                value={assetClass}
                exclusive
                size="small"
                onChange={(_, v) => v && setAssetClass(v)}
              >
                <ToggleButton value="stock">Stocks</ToggleButton>
                <ToggleButton value="crypto">Crypto</ToggleButton>
                <ToggleButton value="all">All</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            {feed && feed.catalysts.length > 0 ? (
              feed.catalysts.map((h, i) => <HeadlineCard key={i} h={h} onAI={openAI} />)
            ) : (
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                {assetClass === "stock"
                  ? "No stock movers right now — the US market may be closed. Switch to Crypto (24/7) or All."
                  : "No movers right now."}
              </Typography>
            )}
          </Grid>
        </Grid>
      )}

      {/* AI read dialog */}
      <Dialog open={dlgOpen} onClose={() => setDlgOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ pr: 6 }}>
          AI read
          <IconButton
            onClick={() => setDlgOpen(false)}
            sx={{ position: "absolute", right: 8, top: 8 }}
            size="small"
          >
            <Close fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {active && (
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 1.5 }}>
              {active.symbol ? `${active.symbol} · ` : ""}
              {active.title}
            </Typography>
          )}
          <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", mb: 2, flexWrap: "wrap" }}>
            <Button variant="contained" onClick={runSummary} disabled={running} sx={{ fontWeight: 600 }}>
              {running ? "Running…" : "Run"}
            </Button>
          </Box>

          <Typography variant="caption" sx={{ color: themeColors.textMuted, display: "block", mb: 2 }}>
            Runs on your own Ollama server. Needs AI switched on (see the README); otherwise it says so.
          </Typography>

          {running && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 2 }}>
              <CircularProgress size={20} />
              <Typography variant="body2" sx={{ color: themeColors.textMuted }}>
                Generating…
              </Typography>
            </Box>
          )}

          {!running && results.length > 0 && (
            <Box sx={{ display: "flex", gap: 3, flexDirection: { xs: "column", md: results.length > 1 ? "row" : "column" } }}>
              {results.map((r) => (
                <ResultPane key={r.provider} r={r} />
              ))}
            </Box>
          )}

          {!running && results.length === 0 && (
            <Alert severity="info" sx={{ borderRadius: "12px" }}>
              Press Run to get a short AI read of this headline.
              Research/education only — never a buy/sell call.
            </Alert>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
