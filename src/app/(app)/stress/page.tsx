"use client";

/** /stress — today's book through six historical episodes, your
 * hypothetical sleeve shocks (editable inline, stored per user) and a USD −10%
 * move. Select a row for the per-holding amounts, paged by sleeve. */

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import {
  Alert as MuiAlert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputBase,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { Add, DeleteOutlined, Thunderstorm } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { StressResult, StressRow } from "@/lib/services/risk/types";
import { money as formatMoney, moneyK as formatMoneyK, monthYear, pct, dayMonthYear } from "@/lib/services/risk/format";
import { useMoney } from "@/components/ui/BaseCurrency";
import {
  AnswerLine,
  FactsOnly,
  Notes,
  PageTitle,
  Pager,
  PendingPanel,
  RiskPage,
  Section,
  StatusLine,
  asOfItems,
  cellSx,
  headSx,
  sticky,
  subtotalSx,
  tone,
  totalSx,
  useRefresh,
  useRiskData,
} from "../risk-sheet/_components/RiskUi";

type Basis = "own" | "proxy";
const NAME_W = 230;

function safeLs(key: string, v?: string): string | null {
  try {
    if (v !== undefined) window.localStorage.setItem(key, v);
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export default function StressPage() {
  const { currency, moneyK } = useMoney();
  const [basis, setBasis] = useState<Basis>("own");
  useEffect(() => {
    const s = safeLs("stress:basis");
    if (s === "own" || s === "proxy") setBasis(s);
  }, []);
  const { ready: stress, pending, refresh, error, loading, reload } = useRiskData<StressResult>(
    `/api/risk/stress?basis=${basis}`,
    "stress",
  );
  const { busy, msg, start } = useRefresh(reload);
  const [selected, setSelected] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { name: string; shocks: Record<string, number> }>>({});
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // Drop a local edit only once the server result reflects it — a background
  // poll must not wipe what is being typed.
  useEffect(() => {
    if (!stress) return;
    setEdits((prev) => {
      const next: typeof prev = {};
      for (const [id, e] of Object.entries(prev)) {
        const row = stress.rows.find((r) => r.id === id);
        if (!row) continue;
        const same =
          row.name === e.name.trim() &&
          Object.keys({ ...e.shocks, ...(row.shocks ?? {}) }).every((k) => (row.shocks?.[k] ?? 0) === (e.shocks[k] ?? 0));
        if (!same) next[id] = e;
      }
      return next;
    });
  }, [stress]);

  const sleeves = useMemo(() => stress?.book.sleeves ?? [], [stress]);
  const sleeveWeight = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of stress?.rows[0]?.lines ?? []) m[l.sleeve] = (m[l.sleeve] ?? 0) + l.weight;
    return m;
  }, [stress]);

  /** Rows with any unsaved hypothetical edits applied locally (instant feedback). */
  const rows: StressRow[] = useMemo(() => {
    if (!stress) return [];
    const total = stress.book.totalValue;
    return stress.rows.map((r) => {
      const e = edits[r.id];
      if (r.kind !== "hypothetical" || !e) return r;
      const sleeveValue: Record<string, number> = {};
      let book = 0;
      for (const s of sleeves) {
        const v = (sleeveWeight[s] ?? 0) * ((e.shocks[s] ?? 0) / 100) * total;
        sleeveValue[s] = v;
        book += v;
      }
      const lines = r.lines.map((l) => ({ ...l, value: l.weight * ((e.shocks[l.sleeve] ?? 0) / 100) * total }));
      return { ...r, name: e.name, shocks: e.shocks, sleeveValue, lines, bookValue: book, bookPct: total ? book / total : 0, valueAtTrough: total + book };
    });
  }, [stress, edits, sleeves, sleeveWeight]);

  const selectedRow = rows.find((r) => r.id === selected) ?? null;

  const save = async (id: string) => {
    const e = edits[id];
    if (!e) return;
    setSaveErr(null);
    const res = await fetch(`/api/risk/scenarios/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: e.name.trim() || "Scenario", shocks: e.shocks }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const j = await res?.json().catch(() => null);
      setSaveErr(j?.error ?? "Could not save the scenario");
      return;
    }
    reload();
  };

  const add = async () => {
    setSaveErr(null);
    const res = await fetch("/api/risk/scenarios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "New scenario", shocks: Object.fromEntries(sleeves.map((s) => [s, 0])) }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const j = await res?.json().catch(() => null);
      setSaveErr(j?.error ?? "Could not add a scenario");
      return;
    }
    reload();
  };

  const remove = async (id: string) => {
    setSaveErr(null);
    const res = await fetch(`/api/risk/scenarios/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) {
      const j = await res?.json().catch(() => null);
      setSaveErr(j?.error ?? "Could not delete the scenario");
      return;
    }
    if (selected === id) setSelected(null);
    reload();
  };

  const edit = (r: StressRow, patch: Partial<{ name: string; shocks: Record<string, number> }>) =>
    setEdits((prev) => {
      const base = prev[r.id] ?? { name: r.name, shocks: { ...(r.shocks ?? {}) } };
      return { ...prev, [r.id]: { name: patch.name ?? base.name, shocks: patch.shocks ?? base.shocks } };
    });

  return (
    <>
      <RiskPage>
        <PageTitle
          icon={<Thunderstorm sx={{ fontSize: 30 }} />}
          title="Stress test"
          right={
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={basis}
                onChange={(_, v) => {
                  if (!v) return;
                  setBasis(v);
                  safeLs("stress:basis", v);
                }}
                aria-label="History basis"
              >
                <ToggleButton value="own">Own history</ToggleButton>
                <ToggleButton value="proxy">Proxies only</ToggleButton>
              </ToggleButtonGroup>
            </Box>
          }
        />

        {error && <MuiAlert severity="error" sx={{ mb: 2 }}>{error}</MuiAlert>}
        {saveErr && <MuiAlert severity="error" sx={{ mb: 2 }} onClose={() => setSaveErr(null)}>{saveErr}</MuiAlert>}
        {!stress && pending && <PendingPanel pending={pending} />}
        {!stress && !pending && loading && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Running the stress test" />
          </Box>
        )}

        {stress && (
          <>
            <AnswerLine>{answerText(stress)}</AnswerLine>
            <StatusLine
              items={asOfItems({
                pricesAsOf: stress.pricesAsOf,
                bookAsOf: stress.book.asOf,
                extra: [basis === "own" ? "own history where it covers the episode, else the sleeve proxy" : "every line on its sleeve proxy"],
              })}
              refresh={refresh}
              onRefresh={() => start(false)}
              busy={busy}
              msg={msg}
            />
            {stress.book.kind === "actual" && (
              <MuiAlert severity="warning" sx={{ mb: 2 }}>
                {stress.book.notes.join(" ")}
              </MuiAlert>
            )}

            <Section
              title="Scenarios"
              right={
                <Button size="small" startIcon={<Add />} onClick={add} sx={{ color: themeColors.sea }}>
                  Add hypothetical
                </Button>
              }
            >
              <TableContainer sx={{ overflowX: "auto" }}>
                <Table size="small" aria-label="Stress scenarios: change per sleeve and for the book" sx={{ borderCollapse: "separate", borderSpacing: 0 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell scope="col" sx={{ ...headSx, ...sticky(0, NAME_W, 3), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }}>
                        Scenario
                      </TableCell>
                      {sleeves.map((s) => (
                        <TableCell key={s} scope="col" align="right" sx={{ ...headSx, whiteSpace: "normal", minWidth: 92 }}>
                          {s}
                          <Box component="span" sx={{ display: "block", fontWeight: 500, textTransform: "none" }}>
                            {pct(sleeveWeight[s] ?? 0, 0)} · {moneyK((sleeveWeight[s] ?? 0) * stress.book.totalValue)}
                          </Box>
                        </TableCell>
                      ))}
                      <TableCell scope="col" align="right" sx={headSx}>Book {currency}</TableCell>
                      <TableCell scope="col" align="right" sx={headSx}>Book %</TableCell>
                      <TableCell scope="col" align="right" sx={headSx}>Book value<br />at trough</TableCell>
                      <TableCell scope="col" sx={headSx}>Entry → trough</TableCell>
                      <TableCell scope="col" align="right" sx={headSx}>On own<br />history</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((r) => (
                      <ScenarioRow
                        key={r.id}
                        r={r}
                        sleeves={sleeves}
                        selected={selected === r.id}
                        onSelect={() => setSelected(selected === r.id ? null : r.id)}
                        onEdit={(p) => edit(r, p)}
                        onSave={() => save(r.id)}
                        onDelete={() => remove(r.id)}
                        canDelete={rows.filter((x) => x.kind === "hypothetical").length > 1}
                      />
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
                Select a row for the amounts per holding. Hypothetical shocks are % per sleeve — type a number, Enter or leave
                the field to save. Episodes: today&apos;s weights, worst entry day to worst later day inside the window.
              </Typography>
            </Section>

            {selectedRow && <Detail row={selectedRow} sleeves={sleeves} total={stress.book.totalValue} />}

            <Section title="Notes">
              <Notes
                title="Episode windows"
                items={rows
                  .filter((r) => r.kind === "episode" && r.window)
                  .map((r) => `${r.name}: ${dayMonthYear(r.window!.from)} – ${dayMonthYear(r.window!.to)}${r.heldFlat.length ? ` · held flat (no data or proxy that early): ${r.heldFlat.join(", ")}` : ""}`)}
              />
              <Notes items={[...(rows.find((r) => r.kind === "currency")?.approxNote ? [rows.find((r) => r.kind === "currency")!.approxNote!] : []), ...stress.flags.map((f) => `${f.symbol}: ${f.message}`)]} />
              <FactsOnly />
            </Section>
          </>
        )}
      </RiskPage>
    </>
  );
}

function answerText(s: StressResult): string {
  const money = (n: number | null | undefined) => formatMoney(n, s.book.currency);
  const moneyK = (n: number | null | undefined) => formatMoneyK(n, s.book.currency);
  const parts: string[] = [];
  if (s.answer.worst) parts.push(`Worst replay: ${s.answer.worst.name} ${moneyK(s.answer.worst.value)} (${pct(s.answer.worst.pct)})`);
  if (s.answer.recent) parts.push(`most recent: ${s.answer.recent.name} ${moneyK(s.answer.recent.value)} (${pct(s.answer.recent.pct)})`);
  const hyp = s.rows.find((r) => r.kind === "hypothetical");
  if (hyp) parts.push(`${hyp.name}: ${moneyK(hyp.bookValue)}`);
  parts.push(`on a book of ${money(s.book.totalValue)}`);
  return parts.join(" · ");
}

function ScenarioRow({
  r,
  sleeves,
  selected,
  onSelect,
  onEdit,
  onSave,
  onDelete,
  canDelete,
}: {
  r: StressRow;
  sleeves: string[];
  selected: boolean;
  onSelect: () => void;
  onEdit: (p: Partial<{ name: string; shocks: Record<string, number> }>) => void;
  onSave: () => void;
  onDelete: () => void;
  canDelete: boolean;
}) {
  const { money } = useMoney();
  const hyp = r.kind === "hypothetical";
  const bg = selected ? "rgba(255, 138, 102,0.10)" : undefined;
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    }
  };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const enterSaves = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
  };
  const cell = { ...cellSx, background: bg };
  return (
    <TableRow
      hover
      selected={selected}
      onClick={onSelect}
      onKeyDown={onKey}
      tabIndex={0}
      aria-selected={selected}
      sx={{ cursor: "pointer", "&:focus-visible": { outline: `2px solid ${themeColors.clay}`, outlineOffset: -2 } }}
    >
      <TableCell
        component="th"
        scope="row"
        sx={{ ...cellSx, ...sticky(0, NAME_W), background: bg ?? themeColors.paper, borderRight: `1px solid ${themeColors.line}`, whiteSpace: "normal" }}
      >
        {hyp ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <InputBase
              value={r.name}
              onClick={stop}
              onChange={(e) => onEdit({ name: e.target.value })}
              onBlur={onSave}
              onKeyDown={enterSaves}
              inputProps={{ "aria-label": "Scenario name", maxLength: 80 }}
              sx={{ fontSize: "0.82rem", fontWeight: 600, flex: 1, borderBottom: `1px dashed ${themeColors.line}` }}
            />
            <Tooltip title={canDelete ? "Delete scenario" : "Keep at least one hypothetical"}>
              <span>
                <IconButton
                  size="small"
                  aria-label={`Delete scenario ${r.name}`}
                  disabled={!canDelete}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete();
                  }}
                >
                  <DeleteOutlined fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        ) : (
          <>
            <Box component="span" sx={{ fontWeight: 600 }}>{r.name}</Box>
            <Typography component="span" variant="caption" sx={{ display: "block", color: themeColors.textMuted }}>
              {r.kind === "episode" ? "historical replay" : "currency move"}
            </Typography>
          </>
        )}
      </TableCell>
      {sleeves.map((s) => {
        const v = r.sleeveValue[s] ?? 0;
        return (
          <TableCell key={s} align="right" sx={{ ...cell, color: tone(v) }}>
            {hyp ? (
              <Box onClick={stop}>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.25 }}>
                  <InputBase
                    type="number"
                    value={Number.isFinite(r.shocks?.[s]) ? r.shocks![s] : 0}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      onEdit({ shocks: { ...(r.shocks ?? {}), [s]: Number.isFinite(n) ? Math.max(-100, Math.min(300, n)) : 0 } });
                    }}
                    onBlur={onSave}
                    onKeyDown={enterSaves}
                    inputProps={{ "aria-label": `${r.name}: shock for ${s} in percent`, step: 5, min: -100, max: 300, style: { textAlign: "right", width: 48 } }}
                    sx={{ fontSize: "0.82rem", fontWeight: 600, borderBottom: `1px dashed ${themeColors.line}` }}
                  />
                  <Box component="span" sx={{ color: themeColors.textMuted }}>%</Box>
                </Box>
                <Box component="span" sx={{ display: "block", fontSize: "0.75rem" }}>{money(v)}</Box>
              </Box>
            ) : (
              money(v)
            )}
          </TableCell>
        );
      })}
      <TableCell align="right" sx={{ ...cell, fontWeight: 600, color: tone(r.bookValue) }}>{money(r.bookValue)}</TableCell>
      <TableCell align="right" sx={{ ...cell, fontWeight: 600, color: tone(r.bookPct) }}>{pct(r.bookPct)}</TableCell>
      <TableCell align="right" sx={cell}>{money(r.valueAtTrough)}</TableCell>
      <TableCell sx={cell}>
        {r.entryDate && r.troughDate ? `${dayMonthYear(r.entryDate)} → ${dayMonthYear(r.troughDate)}` : r.kind === "episode" ? "never fell" : "instant"}
      </TableCell>
      <TableCell align="right" sx={cell}>{r.ownPct == null ? "—" : pct(r.ownPct, 0)}</TableCell>
    </TableRow>
  );
}

function Detail({ row, sleeves, total }: { row: StressRow; sleeves: string[]; total: number }) {
  const { currency, money } = useMoney();
  const [page, setPage] = useState(0);
  const sleeve = sleeves[Math.min(page, sleeves.length - 1)];
  const lines = row.lines.filter((l) => l.sleeve === sleeve);
  const sub = lines.reduce((a, l) => a + l.value, 0);
  const subW = lines.reduce((a, l) => a + l.weight, 0);
  const basisLabel = (b: string | null) =>
    b === "own" ? "own history" : b === "proxy" ? "sleeve proxy" : b === "cash" ? "cash" : b === "flat" ? "held flat — no data" : "—";
  return (
    <Section title={`Per holding — ${row.name}`} right={<Pager index={Math.min(page, sleeves.length - 1)} count={sleeves.length} label={sleeve} onChange={setPage} />}>
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label={`${row.name}: amounts per holding in ${sleeve}`}>
          <TableHead>
            <TableRow>
              <TableCell sx={headSx} scope="col">Holding</TableCell>
              <TableCell sx={headSx} align="right" scope="col">{currency} in book</TableCell>
              <TableCell sx={headSx} align="right" scope="col">{currency} change</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Line %</TableCell>
              <TableCell sx={headSx} scope="col">Price path used</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.key} hover>
                <TableCell component="th" scope="row" sx={cellSx}>
                  <Box component="span" sx={{ fontWeight: 600 }}>{l.ticker ?? "Cash"}</Box>{" "}
                  <Box component="span" sx={{ color: themeColors.textMuted }}>{l.label}</Box>
                </TableCell>
                <TableCell align="right" sx={cellSx}>{money(l.weight * total)}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, fontWeight: 600, color: tone(l.value) }}>{money(l.value)}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, color: tone(l.value) }}>{l.weight ? pct(l.value / (l.weight * total)) : "—"}</TableCell>
                <TableCell sx={cellSx}>{row.kind === "episode" ? basisLabel(l.basis) : row.kind === "currency" ? "USD share of underlying" : "sleeve shock"}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell component="th" scope="row" sx={subtotalSx}>{sleeve} subtotal</TableCell>
              <TableCell align="right" sx={subtotalSx}>{money(subW * total)}</TableCell>
              <TableCell align="right" sx={{ ...subtotalSx, color: tone(sub) }}>{money(sub)}</TableCell>
              <TableCell align="right" sx={{ ...subtotalSx, color: tone(sub) }}>{subW ? pct(sub / (subW * total)) : "—"}</TableCell>
              <TableCell sx={subtotalSx} />
            </TableRow>
            <TableRow>
              <TableCell component="th" scope="row" sx={totalSx}>Book total</TableCell>
              <TableCell align="right" sx={totalSx}>{money(total)}</TableCell>
              <TableCell align="right" sx={{ ...totalSx, color: tone(row.bookValue) }}>{money(row.bookValue)}</TableCell>
              <TableCell align="right" sx={{ ...totalSx, color: tone(row.bookPct) }}>{pct(row.bookPct)}</TableCell>
              <TableCell sx={totalSx}>
                {row.entryDate && row.troughDate ? `${monthYear(row.entryDate)} → ${monthYear(row.troughDate)}` : ""}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
    </Section>
  );
}
