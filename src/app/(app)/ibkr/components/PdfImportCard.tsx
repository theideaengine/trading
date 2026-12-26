"use client";

/* Broker statement PDF import for HAND-KEPT books (broker = "manual").
 * Upload → the local model reads it in the background (poll) → preview with
 * verifier flags and duplicate marks → you tick the rows to keep →
 * confirm writes them in one transaction. Synced books are refused (409). */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import { UploadFile } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";

interface Book {
  id: string;
  name: string;
  broker: string;
}

type Row =
  | { kind: "trade"; ticker: string; side: "BUY" | "SELL"; date: string; shares: number; price: number; fees: number; currency: string }
  | {
      kind: "closed";
      ticker: string;
      openDate?: string | null;
      closeDate: string;
      shares: number;
      openPrice?: number | null;
      closePrice?: number | null;
      realizedGain: number;
      fees: number;
      currency: string;
    }
  | { kind: "financing"; date: string; amount: number; currency: string; label?: string };

interface PreviewRow {
  id: string;
  row: Row;
  pages: string;
  issues: string[];
  duplicate: boolean;
  duplicateOf: "book" | "batch" | null;
  written?: boolean;
}

interface Batch {
  id: string;
  portfolioName: string;
  fileName: string | null;
  status: "processing" | "ready" | "confirming" | "failed" | "confirmed";
  error: string | null;
  pages: number;
  chunksTotal: number;
  chunksDone: number;
  rows: PreviewRow[];
  stats: { total: number; verified: number; flagged: number; duplicates: number };
}

const POLL_MS = 5000;
const n2 = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("en-GB", { maximumFractionDigits: 6 });

function describe(r: Row): { what: string; date: string; amount: string } {
  if (r.kind === "trade")
    return {
      what: `${r.side} ${r.ticker}`,
      date: r.date,
      amount: `${n2(r.shares)} × ${n2(r.price)} ${r.currency}${r.fees ? ` · fee ${n2(r.fees)}` : ""}`,
    };
  if (r.kind === "closed")
    return {
      what: `Closed ${r.ticker}`,
      date: r.closeDate,
      amount: `${n2(r.shares)} · result ${r.realizedGain >= 0 ? "+" : ""}${n2(r.realizedGain)} ${r.currency}`,
    };
  return { what: r.label || "Financing", date: r.date, amount: `${r.amount >= 0 ? "+" : ""}${n2(r.amount)} ${r.currency}` };
}

export default function PdfImportCard() {
  const [books, setBooks] = useState<Book[]>([]);
  const [bookId, setBookId] = useState("");
  const [batch, setBatch] = useState<Batch | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ severity: "success" | "error" | "info" | "warning"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetch("/api/portfolio")
      .then((r) => r.json())
      .then((j) => {
        if (!j?.success) return;
        const manual = (j.data as Book[]).filter((b) => b.broker === "manual");
        setBooks(manual);
        if (manual.length === 1) setBookId(manual[0].id);
      })
      .catch(() => undefined);
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, []);

  const load = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/portfolio/pdf-import/${encodeURIComponent(id)}`);
      const j = await res.json();
      if (!j.success) {
        setMsg({ severity: "error", text: j.error || "Could not load the import." });
        return;
      }
      const b = j.data as Batch;
      setBatch(b);
      if (b.status === "ready")
        setSelected(new Set(b.rows.filter((r) => !r.duplicate && r.issues.length === 0).map((r) => r.id)));
    } catch {
      // Network blip: a fresh object re-arms the poll effect below.
      setBatch((b) => (b ? { ...b } : b));
    }
  }, []);

  // Poll while the background job reads the statement — every load sets a new
  // batch object, which re-arms the timer.
  useEffect(() => {
    if (batch?.status !== "processing") return;
    const id = batch.id;
    pollRef.current = setTimeout(() => load(id), POLL_MS);
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [batch, load]);

  const upload = async (file: File) => {
    if (!bookId) return;
    setBusy(true);
    setMsg(null);
    setBatch(null);
    try {
      const fd = new FormData();
      fd.append("portfolioId", bookId);
      fd.append("file", file);
      const res = await fetch("/api/portfolio/pdf-import", { method: "POST", body: fd });
      const j = await res.json();
      if (!j.success) {
        setMsg({ severity: "error", text: j.error || "Upload failed." });
        if (j.batchId) await load(j.batchId);
        return;
      }
      if (j.data.reused) setMsg({ severity: "info", text: "This file was uploaded before — showing that import." });
      await load(j.data.batchId);
    } catch {
      setMsg({ severity: "error", text: "Upload failed." });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const confirm = async () => {
    if (!batch || !selected.size) return;
    if (!window.confirm(`Write ${selected.size} row(s) into ${batch.portfolioName}?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/portfolio/pdf-import/${batch.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rowIds: [...selected] }),
      });
      const j = await res.json();
      if (!j.success) setMsg({ severity: "error", text: j.error || "Confirm failed." });
      else {
        const d = j.data as { tradesWritten: number; lotsWritten: number; skippedDuplicates: number };
        setMsg({
          severity: "success",
          text: `Imported ${d.tradesWritten} trade(s) and ${d.lotsWritten} closed lot(s)${d.skippedDuplicates ? `, ${d.skippedDuplicates} duplicate(s) skipped` : ""}.`,
        });
        await load(batch.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (!batch) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/portfolio/pdf-import/${batch.id}`, { method: "DELETE" });
      const j = await res.json();
      if (j.success) {
        setBatch(null);
        setMsg({ severity: "info", text: "Import discarded — the file can be uploaded again." });
      } else setMsg({ severity: "error", text: j.error || "Could not discard." });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const editable = batch?.status === "ready";

  return (
    <Card sx={{ mt: 3 }}>
      <CardContent>
        <Typography variant="h6" sx={{ fontWeight: 600 }}>
          Statement PDF import
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary, mb: 2 }}>
          For hand-kept books only. The local model reads the PDF on this machine; every number, date and ticker it returns
          is checked against the statement text — rows that do not match are flagged and left unticked. Nothing is written
          until you confirm.
        </Typography>

        {books.length === 0 ? (
          <Alert severity="info">No hand-kept (manual) book exists — synced books import through Sync, not PDFs.</Alert>
        ) : (
          <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap", mb: 2 }}>
            <FormControl size="small" sx={{ minWidth: 220 }}>
              <InputLabel id="pdf-book">Book</InputLabel>
              <Select labelId="pdf-book" label="Book" value={bookId} onChange={(e) => setBookId(String(e.target.value))}>
                {books.map((b) => (
                  <MenuItem key={b.id} value={b.id}>
                    {b.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f);
              }}
            />
            <Button
              variant="contained"
              startIcon={<UploadFile />}
              disabled={!bookId || busy || batch?.status === "processing"}
              onClick={() => fileRef.current?.click()}
            >
              Upload PDF (≤ 10 MB)
            </Button>
          </Box>
        )}

        {msg && (
          <Alert severity={msg.severity} sx={{ mb: 2 }} onClose={() => setMsg(null)}>
            {msg.text}
          </Alert>
        )}

        {batch?.status === "processing" && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="body2" sx={{ mb: 0.5 }}>
              Reading {batch.fileName ?? "statement"} — part {batch.chunksDone} of {batch.chunksTotal || "…"} (about 1–2.5
              min per part). You can leave this page; come back to the import later.
            </Typography>
            <LinearProgress
              variant={batch.chunksTotal ? "determinate" : "indeterminate"}
              value={batch.chunksTotal ? (batch.chunksDone / batch.chunksTotal) * 100 : 0}
            />
          </Box>
        )}

        {batch?.status === "failed" && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            action={
              <Button color="inherit" size="small" onClick={discard} disabled={busy}>
                Discard
              </Button>
            }
          >
            {batch.error || "The extraction failed."}
          </Alert>
        )}

        {batch && (batch.status === "ready" || batch.status === "confirmed") && (
          <>
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center", mb: 1 }}>
              <Chip size="small" label={`${batch.stats.total} rows`} />
              <Chip size="small" label={`${batch.stats.verified} verified`} sx={{ color: themeColors.olive }} />
              {batch.stats.flagged > 0 && (
                <Chip size="small" label={`${batch.stats.flagged} flagged`} sx={{ color: themeColors.clayText }} />
              )}
              {batch.stats.duplicates > 0 && <Chip size="small" label={`${batch.stats.duplicates} already in the book`} />}
              {batch.status === "confirmed" && <Chip size="small" color="success" label="Imported" />}
              <Box sx={{ flex: 1 }} />
              {editable && (
                <>
                  <Button size="small" onClick={discard} disabled={busy}>
                    Discard
                  </Button>
                  <Button variant="contained" size="small" onClick={confirm} disabled={busy || selected.size === 0}>
                    Import {selected.size} selected
                  </Button>
                </>
              )}
            </Box>
            {batch.error && (
              <Alert severity="warning" sx={{ mb: 1 }}>
                {batch.error}
              </Alert>
            )}
            <TableContainer sx={{ maxHeight: 480 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox" />
                    <TableCell>Row</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Amount</TableCell>
                    <TableCell>Page</TableCell>
                    <TableCell>Check</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {batch.rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} sx={{ color: themeColors.textMuted }}>
                        The model found no trades, closed positions or financing rows.
                      </TableCell>
                    </TableRow>
                  )}
                  {batch.rows.map((r) => {
                    const d = describe(r.row);
                    return (
                      <TableRow key={r.id} sx={{ opacity: r.duplicate ? 0.55 : 1 }}>
                        <TableCell padding="checkbox">
                          <Checkbox
                            size="small"
                            checked={batch.status === "confirmed" ? !!r.written : selected.has(r.id)}
                            disabled={!editable || r.duplicate}
                            onChange={() => toggle(r.id)}
                            slotProps={{ input: { "aria-label": `select ${d.what}` } }}
                          />
                        </TableCell>
                        <TableCell>{d.what}</TableCell>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>{d.date}</TableCell>
                        <TableCell>{d.amount}</TableCell>
                        <TableCell>{r.pages}</TableCell>
                        <TableCell>
                          {r.duplicate ? (
                            <Chip size="small" label={r.duplicateOf === "book" ? "in book" : "repeat in PDF"} />
                          ) : r.issues.length ? (
                            <Tooltip title={r.issues.join(" · ")}>
                              <Chip size="small" label="flagged" sx={{ color: themeColors.clayText }} />
                            </Tooltip>
                          ) : (
                            <Chip size="small" label="verified" sx={{ color: themeColors.olive }} />
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </CardContent>
    </Card>
  );
}
