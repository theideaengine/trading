"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  Button,
  CircularProgress,
  Chip,
  Paper,
} from "@mui/material";
import { Send, Psychology, TrendingUp } from "@mui/icons-material";
import MarkdownMessage from "@/components/ui/MarkdownMessage";
import { themeColors } from "@/lib/theme-constants";

interface Message {
  role: "user" | "assistant";
  content: string;
  ticker?: string;
}

type PersonaKey = "buffett" | "lynch" | "graham" | "munger" | "marks";

const PERSONA_OPTIONS: Array<{ key: PersonaKey; label: string }> = [
  { key: "buffett", label: "Buffett" },
  { key: "lynch", label: "Lynch" },
  { key: "graham", label: "Graham" },
  { key: "munger", label: "Munger" },
  { key: "marks", label: "Marks" },
];

const QUICK_PROMPTS = [
  {
    label: "Analyze NVDA",
    ticker: "NVDA",
    message: "Analyze NVIDIA's current valuation and growth prospects.",
  },
  {
    label: "Bull vs bear: AAPL",
    ticker: "AAPL",
    message:
      "Lay out the bull case and the bear case for Apple right now — the key catalysts and the main risks for each side. Research only.",
  },
  {
    label: "AI chip leaders",
    message:
      "Among the AI-semiconductor names (NVDA, AMD, AVGO, QCOM, INTC), which have the strongest fundamentals and relative strength right now? Rank them and explain why.",
  },
  {
    label: "AMD vs NVDA",
    message:
      "Compare AMD and NVIDIA as AI-semiconductor plays — valuation, growth drivers, and which is the stronger setup. Research only.",
  },
  {
    label: "Hyperscaler AI capex",
    message:
      "How is AI capital spending affecting Microsoft, Amazon, Google and Meta — who's investing most aggressively and is it translating into results?",
  },
  {
    label: "Analyze TSLA",
    ticker: "TSLA",
    message:
      "Analyze Tesla's valuation, growth, and the bull/bear debate around the stock.",
  },
  {
    label: "Compare MSFT vs GOOGL",
    message:
      "Compare Microsoft and Google as investments. Which offers better value?",
  },
  {
    label: "Swing setup: TSLA",
    ticker: "TSLA",
    message:
      "What's the technical swing setup on Tesla — trend, key support/resistance levels, and what would confirm an entry vs invalidate it? Research/education only, not advice.",
  },
  {
    label: "Sector rotation",
    message:
      "Where is money rotating across sectors right now — which groups are leading and which are lagging, and what does that imply for a momentum trader?",
  },
  {
    label: "Position size at 1% risk",
    message:
      "Walk me through sizing a stock trade at 1% risk on a 15,000 account, with a worked example entry and stop. Educational.",
  },
  {
    label: "Value Stocks",
    message:
      "What are some indicators of good value stocks to look for in the current market?",
  },
  {
    label: "Analyze AAPL",
    ticker: "AAPL",
    message: "Summarise Apple's last four quarters.",
  },
];

export default function AIAnalystPage() {
  return (
    <Suspense
      fallback={
        <>
          <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
            <CircularProgress sx={{ color: themeColors.gold }} />
          </Box>
        </>
      }
    >
      <AIAnalystContent />
    </Suspense>
  );
}

function AIAnalystContent() {
  const searchParams = useSearchParams();
  const initialTicker = searchParams.get("ticker") || "";
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(
    initialTicker ? `Analyze ${initialTicker}` : "",
  );
  const [ticker, setTicker] = useState(initialTicker);
  const [persona, setPersona] = useState<PersonaKey | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("Analyzing…");
  const [chatId, setChatId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (message?: string, overrideTicker?: string) => {
    const msg = message || input;
    if (!msg.trim() || loading) return;

    const userMsg: Message = {
      role: "user",
      content: msg,
      ticker: overrideTicker || ticker || undefined,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);
    setLoadingLabel("Analyzing…");

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: msg,
          chatId,
          ticker: overrideTicker || ticker || undefined,
          persona: persona || undefined,
        }),
      });
      const json = await res.json();

      if (json.success) {
        setChatId(json.data.chatId);
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: json.data.response },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `Error: ${json.error}` },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Failed to connect to AI service." },
      ]);
    }
    setLoading(false);
  };

  return (
    <>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          height: "calc(100vh - 48px)",
        }}
      >
        {/* Header */}
        <Box sx={{ mb: 2 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Psychology sx={{ color: themeColors.gold, fontSize: 32 }} />
            <Typography
              variant="h4"
              sx={{
                fontWeight: 600,
                color: "var(--ink)",
              fontFamily: "var(--font-display)",

              }}
            >
              AI Analyst
            </Typography>
          </Box>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Ask a local AI model about a stock. Needs Ollama, and a free FMP key for the company numbers.
          </Typography>
        </Box>

        {/* Quick Prompts */}
        {messages.length === 0 && (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 3 }}>
            {QUICK_PROMPTS.map((qp) => (
              <Chip
                key={qp.label}
                label={qp.label}
                onClick={() => handleSend(qp.message, qp.ticker)}
                sx={{
                  cursor: "pointer",
                  "&:hover": {
                    backgroundColor: "rgba(255, 138, 102, 0.15)",
                    borderColor: themeColors.gold,
                  },
                }}
                variant="outlined"
                icon={<TrendingUp sx={{ fontSize: 16 }} />}
              />
            ))}
          </Box>
        )}

        {/* Messages */}
        <Box sx={{ flex: 1, overflow: "auto", mb: 2 }}>
          {messages.map((msg, i) => (
            <Box
              key={i}
              sx={{
                display: "flex",
                justifyContent: msg.role === "user" ? "flex-end" : "flex-start",
                mb: 2,
              }}
            >
              <Paper
                sx={{
                  p: 2,
                  maxWidth: "80%",
                  borderRadius: 3,
                  backgroundColor:
                    msg.role === "user"
                      ? "rgba(108, 201, 218, 0.15)"
                      : "#0e2a3f",
                  border: `1px solid ${msg.role === "user" ? "rgba(108, 201, 218, 0.3)" : "rgba(255, 138, 102, 0.15)"}`,
                }}
              >
                {msg.ticker && (
                  <Chip
                    label={msg.ticker}
                    size="small"
                    sx={{
                      mb: 1,
                      fontSize: "0.75rem",
                      color: themeColors.gold,
                      borderColor: themeColors.gold,
                    }}
                    variant="outlined"
                  />
                )}
                {msg.role === "assistant" ? (
                  <MarkdownMessage content={msg.content} />
                ) : (
                  <Typography
                    variant="body2"
                    sx={{ whiteSpace: "pre-wrap", lineHeight: 1.8 }}
                  >
                    {msg.content}
                  </Typography>
                )}
              </Paper>
            </Box>
          ))}
          {loading && (
            <Box sx={{ display: "flex", justifyContent: "flex-start", mb: 2 }}>
              <Paper
                sx={{
                  p: 2,
                  borderRadius: 3,
                  backgroundColor: "#143650",
                  border: "1px solid rgba(255, 138, 102, 0.15)",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <CircularProgress
                    size={16}
                    sx={{ color: themeColors.gold }}
                  />
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary }}
                  >
                    {loadingLabel}
                  </Typography>
                </Box>
              </Paper>
            </Box>
          )}
          <div ref={messagesEndRef} />
        </Box>

        {/* Persona selector */}
        <Box
          sx={{
            display: "flex",
            gap: 0.75,
            flexWrap: "wrap",
            mb: 1,
            alignItems: "center",
          }}
        >
          <Typography
            variant="caption"
            sx={{ color: themeColors.textMuted, mr: 0.5 }}
          >
            Lens:
          </Typography>
          <Chip
            label="None"
            size="small"
            onClick={() => setPersona(null)}
            variant={persona === null ? "filled" : "outlined"}
            sx={{
              fontSize: "0.75rem",
              ...(persona === null && {
                backgroundColor: "rgba(255, 138, 102, 0.2)",
                color: themeColors.gold,
              }),
            }}
          />
          {PERSONA_OPTIONS.map((p) => (
            <Chip
              key={p.key}
              label={p.label}
              size="small"
              onClick={() => setPersona(p.key)}
              variant={persona === p.key ? "filled" : "outlined"}
              sx={{
                fontSize: "0.75rem",
                cursor: "pointer",
                ...(persona === p.key && {
                  backgroundColor: "rgba(255, 138, 102, 0.2)",
                  color: themeColors.gold,
                  borderColor: themeColors.gold,
                }),
              }}
            />
          ))}
        </Box>

        {/* Input */}
        <Card>
          <CardContent>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                size="small"
                label="Ticker (optional)"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                sx={{ width: 120 }}
                placeholder="e.g. AAPL"
              />
              <TextField
                size="small"
                fullWidth
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about any stock or market topic..."
                onKeyDown={(e) =>
                  e.key === "Enter" && !e.shiftKey && handleSend()
                }
              />
              <Button
                variant="contained"
                onClick={() => handleSend()}
                disabled={loading || !input.trim()}
                sx={{ minWidth: 48 }}
              >
                <Send />
              </Button>
            </Box>
          </CardContent>
        </Card>
      </Box>
    </>
  );
}
