"use client";

/* /settings: the one choice that changes every total, the base currency. */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Box, Button, Card, CardContent, CircularProgress, MenuItem, TextField, Typography } from "@mui/material";
import { useBaseCurrency } from "@/components/ui/BaseCurrency";
import { BASE_CURRENCIES, BASE_CURRENCY_NAMES, type BaseCurrency } from "@/lib/currencies";
import { themeColors } from "@/lib/theme-constants";

export default function SettingsPage() {
  const router = useRouter();
  const current = useBaseCurrency();
  const [choice, setChoice] = useState<BaseCurrency>(current);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ severity: "success" | "error"; text: string } | null>(null);

  useEffect(() => setChoice(current), [current]);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseCurrency: choice }),
      });
      const json = await res.json();
      if (json.success) {
        setMsg({ severity: "success", text: `Totals are now in ${json.data.baseCurrency}.` });
        router.refresh(); // the menu, tickers and every page read the new currency
      } else setMsg({ severity: "error", text: json.error || "Could not save the setting." });
    } catch {
      setMsg({ severity: "error", text: "Could not save the setting." });
    }
    setBusy(false);
  };

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" sx={{ fontWeight: 600 }}>
          Settings
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          What every total in the app is shown in.
        </Typography>
      </Box>

      <Card sx={{ maxWidth: 640 }}>
        <CardContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <TextField
            select
            size="small"
            label="Base currency"
            value={choice}
            onChange={(e) => setChoice(e.target.value as BaseCurrency)}
            helperText="Portfolio totals, cash flows, performance history and the risk views use this currency."
          >
            {BASE_CURRENCIES.map((c) => (
              <MenuItem key={c} value={c}>
                {BASE_CURRENCY_NAMES[c]}
              </MenuItem>
            ))}
          </TextField>
          <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
            Prices stay in the currency they trade in. They are converted with the free exchange rates the app already
            uses: Yahoo Finance for live totals and ECB reference rates for the risk views, crossed through the euro.
            When you change the currency, the stored daily history and cash flows are multiplied once by today&apos;s
            rate. A single rate leaves every percentage (returns, drawdown) unchanged; only the amounts change.
          </Typography>
          {msg && <Alert severity={msg.severity}>{msg.text}</Alert>}
          <Box>
            <Button variant="contained" onClick={() => void save()} disabled={busy || choice === current}>
              {busy ? <CircularProgress size={20} /> : "Save"}
            </Button>
          </Box>
        </CardContent>
      </Card>
    </>
  );
}
