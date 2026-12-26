"use client";

import { useEffect, useRef, useState } from "react";
import { Snackbar, Alert as MuiAlert } from "@mui/material";

interface AlertRow {
  id: string;
  ticker: string;
  condition: string;
  threshold: number;
  triggered: boolean;
  triggeredAt: string | null;
  notifyInApp: boolean;
}

const POLL_MS = 45_000;

function beep() {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const t = ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    osc.start(t);
    osc.stop(t + 0.42);
    osc.onended = () => ctx.close();
  } catch {
    /* audio blocked (autoplay policy) — desktop/toast still fire */
  }
}

function label(a: AlertRow): string {
  const cond = a.condition.replace(/_/g, " ").toLowerCase();
  return `${a.ticker} ${cond} ${a.threshold}`;
}

export default function AlertNotifier() {
  const seen = useRef<Set<string> | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    // "seen" is persisted in sessionStorage so notifications survive page
    // navigation — AppShell remounts this component on every route change, and
    // without persistence each navigation re-seeded the baseline and a fresh
    // trigger was swallowed instead of notified.
    const SEEN_KEY = "alertNotifierSeen";
    const loadSeen = (): Set<string> | null => {
      try {
        const raw = sessionStorage.getItem(SEEN_KEY);
        return raw ? new Set(JSON.parse(raw) as string[]) : null;
      } catch {
        return null;
      }
    };
    const saveSeen = (s: Set<string>) => {
      try {
        sessionStorage.setItem(SEEN_KEY, JSON.stringify([...s]));
      } catch {
        /* storage unavailable — in-memory only */
      }
    };
    seen.current = loadSeen();

    let alive = true;

    const poll = async () => {
      try {
        const res = await fetch("/api/alerts");
        const json = await res.json();
        if (!alive || !json.success || !Array.isArray(json.data)) return;

        const fired = (json.data as AlertRow[]).filter(
          (a) => a.triggered && a.notifyInApp && a.triggeredAt,
        );

        // First load this session — seed without notifying so we don't replay
        // triggers that fired before the app was opened.
        if (seen.current === null) {
          seen.current = new Set(fired.map((a) => `${a.id}:${a.triggeredAt}`));
          saveSeen(seen.current);
          return;
        }

        for (const a of fired) {
          const key = `${a.id}:${a.triggeredAt}`;
          if (seen.current.has(key)) continue;
          seen.current.add(key);
          saveSeen(seen.current);
          setToast(`Alert: ${label(a)}`);
          beep();
          if (
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            try {
              new Notification("Trading alert", { body: label(a) });
            } catch {
              /* ignore */
            }
          }
        }
      } catch {
        /* network hiccup — retry next tick */
      }
    };

    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return (
    <Snackbar
      open={!!toast}
      autoHideDuration={8000}
      onClose={() => setToast(null)}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
    >
      <MuiAlert
        severity="info"
        variant="filled"
        onClose={() => setToast(null)}
        sx={{ width: "100%" }}
      >
        {toast}
      </MuiAlert>
    </Snackbar>
  );
}
