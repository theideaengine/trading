"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Box, Button, CircularProgress, MenuItem, TextField, Typography } from "@mui/material";
import { authPalette } from "@/lib/theme-constants";
import { BASE_CURRENCIES, BASE_CURRENCY_NAMES, DEFAULT_BASE_CURRENCY, type BaseCurrency } from "@/lib/currencies";
import { AuthShell } from "@/components/auth/AuthShell";

// Same panel as the login page.
const { clay: CLAY, clayDeep: CLAY_DEEP, ink: INK, muted: MUTED, line: LINE } = authPalette;

const primarySx = {
  py: 1.4,
  borderRadius: "9999px",
  background: CLAY_DEEP,
  color: "#071b2b",
  fontWeight: 600,
  textTransform: "none",
  "&:hover": { background: "#ffa183" },
  "&.Mui-disabled": { background: "rgba(180, 214, 240,0.12)", color: "#bccddb" },
} as const;

const secondarySx = {
  py: 1.4,
  borderRadius: "9999px",
  borderColor: LINE,
  color: INK,
  fontWeight: 600,
  textTransform: "none",
  background: "#143650",
  "&:hover": { borderColor: CLAY, background: "#143650" },
} as const;

export function SetupForm({ own }: { own: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "own">(own ? "own" : "choose");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [baseCurrency, setBaseCurrency] = useState<BaseCurrency>(DEFAULT_BASE_CURRENCY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(body: object) {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "That did not work. Please try again.");
        setBusy(false);
        return;
      }
      router.push("/dashboard");
      router.refresh(); // the new session applies to everything
    } catch {
      setError("Network error");
      setBusy(false);
    }
  }

  return (
    <AuthShell>
        <Typography sx={{ color: MUTED, fontSize: "0.95rem", mb: 3 }}>
          {mode === "choose"
            ? "Research and portfolio tracking. Everything stays on this computer."
            : "Create your login for this computer."}
        </Typography>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}

        {mode === "choose" ? (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
            <Box>
              <Button fullWidth disabled={busy} onClick={() => send({ mode: "demo" })} sx={primarySx}>
                {busy ? <CircularProgress size={22} sx={{ color: "#071b2b" }} /> : "Look around with demo data"}
              </Button>
              <Typography sx={{ color: MUTED, fontSize: "0.8rem", mt: 1 }}>
                An invented brokerage account with trades, dividends and history. Change anything you like.
              </Typography>
            </Box>
            <Box>
              <Button fullWidth variant="outlined" disabled={busy} onClick={() => setMode("own")} sx={secondarySx}>
                Start with my own account
              </Button>
              <Typography sx={{ color: MUTED, fontSize: "0.8rem", mt: 1 }}>
                You can also do this later. The demo is then deleted.
              </Typography>
            </Box>
            <Typography sx={{ color: MUTED, fontSize: "0.75rem", borderTop: `1px solid ${LINE}`, pt: 2 }}>
              Not financial advice. Information for research and education only; nothing here is a recommendation to buy or sell.
            </Typography>
          </Box>
        ) : (
          <Box
            component="form"
            sx={{ display: "flex", flexDirection: "column", gap: 2 }}
            onSubmit={(e) => {
              e.preventDefault();
              void send({ mode: "own", email, password, baseCurrency });
            }}
          >
            <TextField
              label="Email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              helperText="Only your name for signing in. Nothing is ever sent to it."
            />
            <TextField
              label="Password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              slotProps={{ htmlInput: { minLength: 12 } }}
              helperText="At least 12 characters. Write it down: there is no reset by email."
            />
            <TextField
              select
              label="Base currency"
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value as BaseCurrency)}
              helperText="Every total is shown in this currency. You can change it later in Settings."
            >
              {BASE_CURRENCIES.map((c) => (
                <MenuItem key={c} value={c}>
                  {BASE_CURRENCY_NAMES[c]}
                </MenuItem>
              ))}
            </TextField>
            <Button type="submit" fullWidth disabled={busy} sx={primarySx}>
              {busy ? <CircularProgress size={22} sx={{ color: "#071b2b" }} /> : "Create my login"}
            </Button>
            <Button fullWidth variant="outlined" disabled={busy} onClick={() => setMode("choose")} sx={secondarySx}>
              Back
            </Button>
          </Box>
        )}
    </AuthShell>
  );
}
