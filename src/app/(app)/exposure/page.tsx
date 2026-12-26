"use client";

/** /exposure — what the book owns once each ETF is opened up: issuers after
 * look-through (paged ‹ ›), theme × sleeve, currency by underlying with the
 * USD −10% effect. Facts only. */

import { useState } from "react";
import {
  Alert as MuiAlert,
  Box,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Hub } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { ExposureResult, IssuerRow } from "@/lib/services/risk/exposure";
import type { RiskSheet } from "@/lib/services/risk/types";
import { dayMonthYear, num, pct } from "@/lib/services/risk/format";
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

type Exposure = ExposureResult & { book: RiskSheet["book"] };
const PAGE = 20;
const TECH_THEMES = ["Technology", "Tech (rest of index)"];

export default function ExposurePage() {
  const { ready: ex, pending, refresh, error, loading, reload } = useRiskData<Exposure>(`/api/risk/exposure`, "exposure");
  const { busy, msg, start } = useRefresh(reload);
  const [page, setPage] = useState(0);

  return (
    <>
      <RiskPage>
        <PageTitle
          icon={<Hub sx={{ fontSize: 30 }} />}
          title="Exposure"
        />
        {error && <MuiAlert severity="error" sx={{ mb: 2 }}>{error}</MuiAlert>}
        {!ex && pending && <PendingPanel pending={pending} />}
        {!ex && !pending && loading && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Computing exposure" />
          </Box>
        )}
        {ex && (
          <>
            <AnswerLine>{answerText(ex)}</AnswerLine>
            <StatusLine
              items={asOfItems({
                pricesAsOf: null,
                bookAsOf: ex.book.asOf,
                extra: [
                  ex.etfs.filter((e) => e.asOf).length
                    ? `fund top-10 lists from Yahoo, ${dayMonthYear(ex.etfs.find((e) => e.asOf)!.asOf!.slice(0, 10))}`
                    : "no fund look-through data yet",
                ],
              })}
              refresh={refresh}
              onRefresh={() => start(false)}
              busy={busy}
              msg={msg}
            />
            {ex.book.kind === "actual" && <MuiAlert severity="warning" sx={{ mb: 2 }}>{ex.book.notes.join(" ")}</MuiAlert>}
            <IssuerTable ex={ex} page={page} setPage={setPage} />
            <ThemeMatrix ex={ex} />
            <CurrencyTable ex={ex} />
            <Section title="How these numbers are made">
              <Notes
                title="Method"
                items={[
                  "Each ETF is opened up with Yahoo's top-10 holdings and sector weights. Only the top ten are named; the rest of each fund is one \"other constituents\" row.",
                  "Themes are this app's own map: Alphabet and Meta count as technology even though Yahoo files them under communication services. A fund's unnamed rest is split by its sector weights, net of the named ten.",
                  "Currency is the currency of the underlying business, not of the listing. Fund splits marked approx. are index weights, not look-through. Gold, commodities and crypto are priced in USD and counted there.",
                  "Concentration counts named exposures only; each fund's unnamed rest and cash are treated as fully spread.",
                ]}
              />
              <Notes title="Data flags" items={ex.flags} />
              <FactsOnly />
            </Section>
          </>
        )}
      </RiskPage>
    </>
  );
}

function answerText(ex: Exposure): string {
  const a = ex.answer;
  const parts = [`Top-10 ${pct(a.top10Pct)}`];
  if (a.lookthrough)
    parts.push(
      `${a.lookthrough.key} ${pct(a.lookthrough.totalPct)} after look-through (${pct(a.lookthrough.directPct)} direct + ${pct(a.lookthrough.viaPct)} via ETFs)`,
    );
  parts.push(`technology ${pct(a.techPct)}`);
  parts.push(`USD-linked ~${pct(a.usdPct, 0)}`);
  return parts.join(" · ");
}

function IssuerTable({ ex, page, setPage }: { ex: Exposure; page: number; setPage: (i: number) => void }) {
  const { currency, money } = useMoney();
  const pages = Math.max(1, Math.ceil(ex.issuers.length / PAGE));
  const p = Math.min(page, pages - 1);
  const rows = ex.issuers.slice(p * PAGE, p * PAGE + PAGE);
  const etfs = ex.etfs.filter((e) => e.covered).map((e) => e.symbol);
  const sum = (list: IssuerRow[], f: (r: IssuerRow) => number) => list.reduce((a, r) => a + f(r), 0);
  const W1 = 36;
  const W2 = 190;
  const renderRow = (r: IssuerRow, i: number) => (
    <TableRow hover key={r.key}>
      <TableCell sx={{ ...cellSx, ...sticky(0, W1), color: themeColors.textMuted }}>{i}</TableCell>
      <TableCell component="th" scope="row" sx={{ ...cellSx, ...sticky(W1, W2), whiteSpace: "normal", borderRight: `1px solid ${themeColors.line}` }}>
        <Box component="span" sx={{ fontWeight: r.kind === "fund-rest" ? 500 : 700, fontStyle: r.kind === "fund-rest" ? "italic" : undefined }}>
          {r.kind === "fund-rest" ? r.name : r.key.startsWith("CASH") ? "Cash" : r.key}
        </Box>
        <Typography component="span" variant="caption" sx={{ display: "block", color: themeColors.textMuted, lineHeight: 1.2 }}>
          {r.kind === "fund-rest" ? r.note : r.name}
        </Typography>
      </TableCell>
      <TableCell align="right" sx={cellSx}>{r.directValue ? money(r.directValue) : "—"}</TableCell>
      {etfs.map((e) => (
        <TableCell key={e} align="right" sx={cellSx}>{r.viaValue[e] ? money(r.viaValue[e]) : "—"}</TableCell>
      ))}
      <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>{money(r.totalValue)}</TableCell>
      <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>{pct(r.totalPct, 2)}</TableCell>
      <TableCell sx={cellSx}>{r.theme === "mixed" ? "mixed (see theme table)" : r.theme}</TableCell>
      <TableCell sx={cellSx}>{r.currency}</TableCell>
    </TableRow>
  );
  const renderTot = (label: string, list: IssuerRow[], sx: object) => (
    <TableRow key={label}>
      <TableCell sx={{ ...sx, ...sticky(0, W1), background: themeColors.sand }} />
      <TableCell component="th" scope="row" sx={{ ...sx, ...sticky(W1, W2), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }}>{label}</TableCell>
      <TableCell align="right" sx={sx}>{money(sum(list, (r) => r.directValue))}</TableCell>
      {etfs.map((e) => (
        <TableCell key={e} align="right" sx={sx}>{money(sum(list, (r) => r.viaValue[e] ?? 0))}</TableCell>
      ))}
      <TableCell align="right" sx={sx}>{money(sum(list, (r) => r.totalValue))}</TableCell>
      <TableCell align="right" sx={sx}>{pct(sum(list, (r) => r.totalPct), 1)}</TableCell>
      <TableCell sx={sx} colSpan={2} />
    </TableRow>
  );
  return (
    <Section
      title="Issuers after look-through"
      right={
        <Pager
          index={p}
          count={pages}
          label={`Rows ${p * PAGE + 1}–${Math.min(ex.issuers.length, (p + 1) * PAGE)} of ${ex.issuers.length}`}
          onChange={setPage}
          what="page"
        />
      }
    >
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Issuers after ETF look-through" sx={{ borderCollapse: "separate", borderSpacing: 0 }}>
          <TableHead>
            <TableRow>
              <TableCell scope="col" sx={{ ...headSx, ...sticky(0, W1, 3), background: themeColors.sand }}>#</TableCell>
              <TableCell scope="col" sx={{ ...headSx, ...sticky(W1, W2, 3), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }}>Issuer</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Direct {currency}</TableCell>
              {etfs.map((e) => (
                <TableCell key={e} scope="col" align="right" sx={headSx}>via<br />{e}</TableCell>
              ))}
              <TableCell scope="col" align="right" sx={headSx}>Total {currency}</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Total %</TableCell>
              <TableCell scope="col" sx={headSx}>Theme</TableCell>
              <TableCell scope="col" sx={headSx}>Currency<br />(underlying)</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r, k) => renderRow(r, p * PAGE + k + 1))}
            {renderTot("This page", rows, subtotalSx)}
            {renderTot("Book total", ex.issuers, totalSx)}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ display: "flex", gap: 3, flexWrap: "wrap", px: 0.5, mt: 1 }}>
        {[
          ["HHI (named exposures)", num(ex.footer.hhi, 4)],
          ["Effective lines (1/HHI)", num(ex.footer.effective, 1)],
          [`Top 1${ex.footer.top1Name ? ` (${ex.footer.top1Name})` : ""}`, pct(ex.footer.top1)],
          ["Top 5", pct(ex.footer.top5)],
          ["Top 10", pct(ex.footer.top10)],
        ].map(([k, v]) => (
          <Typography key={k} variant="caption" sx={{ color: themeColors.textSecondary }}>
            {k}: <Box component="span" sx={{ fontWeight: 600, color: themeColors.textPrimary }}>{v}</Box>
          </Typography>
        ))}
      </Box>
    </Section>
  );
}

function ThemeMatrix({ ex }: { ex: Exposure }) {
  const { currency, money } = useMoney();
  const m = ex.themeMatrix;
  const total = ex.totalValue || 1;
  const techRows = m.themes.filter((t) => TECH_THEMES.includes(t));
  const techBySleeve = (s: string) => techRows.reduce((a, t) => a + (m.cells[t]?.[s] ?? 0), 0);
  const techTotal = techRows.reduce((a, t) => a + (m.themeTotals[t] ?? 0), 0);
  const lastTech = techRows[techRows.length - 1];
  return (
    <Section title={`Theme × sleeve (${currency}, after look-through)`}>
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Euros per theme and sleeve">
          <TableHead>
            <TableRow>
              <TableCell scope="col" sx={headSx}>Theme</TableCell>
              {m.sleeves.map((s) => (
                <TableCell key={s} scope="col" align="right" sx={{ ...headSx, whiteSpace: "normal", minWidth: 80 }}>{s}</TableCell>
              ))}
              <TableCell scope="col" align="right" sx={headSx}>Total {currency}</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>% of book</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {m.themes.map((t) => (
              <Frag key={t}>
                <TableRow hover>
                  <TableCell component="th" scope="row" sx={{ ...cellSx, fontWeight: 600 }}>{t}</TableCell>
                  {m.sleeves.map((s) => (
                    <TableCell key={s} align="right" sx={cellSx}>{m.cells[t]?.[s] ? money(m.cells[t][s]) : "—"}</TableCell>
                  ))}
                  <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>{money(m.themeTotals[t])}</TableCell>
                  <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>{pct(m.themeTotals[t] / total)}</TableCell>
                </TableRow>
                {t === lastTech && (
                  <TableRow>
                    <TableCell component="th" scope="row" sx={subtotalSx}>Technology subtotal</TableCell>
                    {m.sleeves.map((s) => (
                      <TableCell key={s} align="right" sx={subtotalSx}>{techBySleeve(s) ? money(techBySleeve(s)) : "—"}</TableCell>
                    ))}
                    <TableCell align="right" sx={subtotalSx}>{money(techTotal)}</TableCell>
                    <TableCell align="right" sx={subtotalSx}>{pct(techTotal / total)}</TableCell>
                  </TableRow>
                )}
              </Frag>
            ))}
            <TableRow>
              <TableCell component="th" scope="row" sx={totalSx}>Book total</TableCell>
              {m.sleeves.map((s) => (
                <TableCell key={s} align="right" sx={totalSx}>{money(m.sleeveTotals[s])}</TableCell>
              ))}
              <TableCell align="right" sx={totalSx}>{money(ex.totalValue)}</TableCell>
              <TableCell align="right" sx={totalSx}>{pct(1)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
      {ex.answer.coreTechPp > 0 && (
        <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
          Technology sector weight inside the index funds adds {pct(ex.answer.coreTechPp, 1)} of the book (Yahoo sector weights × fund value).
        </Typography>
      )}
    </Section>
  );
}

function Frag({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function CurrencyTable({ ex }: { ex: Exposure }) {
  const { currency, money } = useMoney();
  const effect = ex.currencies.reduce((a, c) => a + c.usdMoveValue, 0);
  // A USD base cannot move against itself, so the column only exists for the other base currencies.
  const usdMoves = currency !== "USD";
  return (
    <Section title="Currency by underlying">
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Currency exposure by underlying">
          <TableHead>
            <TableRow>
              <TableCell scope="col" sx={headSx}>Currency</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>{currency}</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>% of book</TableCell>
              {usdMoves && <TableCell scope="col" align="right" sx={headSx}>Change if USD {ex.usdMovePct}%<br />vs {currency}</TableCell>}
              <TableCell scope="col" sx={headSx}>Largest contributors</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {ex.currencies.map((c) => (
              <TableRow key={c.currency} hover>
                <TableCell component="th" scope="row" sx={{ ...cellSx, fontWeight: 600, whiteSpace: "normal" }}>
                  {c.label}
                  {c.approx ? " · approx." : ""}
                </TableCell>
                <TableCell align="right" sx={cellSx}>{money(c.value)}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>{pct(c.pct)}</TableCell>
                {usdMoves && (
                  <TableCell align="right" sx={{ ...cellSx, color: tone(c.usdMoveValue), fontWeight: 600 }}>{c.usdMoveValue ? money(c.usdMoveValue) : "—"}</TableCell>
                )}
                <TableCell sx={{ ...cellSx, whiteSpace: "normal", color: themeColors.textSecondary }}>
                  {c.contributors.slice(0, 5).map((x) => `${x.label} ${money(x.value)}`).join(" · ")}
                  {c.contributors.length > 5 ? ` · +${c.contributors.length - 5} more` : ""}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell component="th" scope="row" sx={totalSx}>Book total</TableCell>
              <TableCell align="right" sx={totalSx}>{money(ex.totalValue)}</TableCell>
              <TableCell align="right" sx={totalSx}>{pct(1)}</TableCell>
              {usdMoves && <TableCell align="right" sx={{ ...totalSx, color: tone(effect) }}>{money(effect)}</TableCell>}
              <TableCell sx={totalSx} />
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
    </Section>
  );
}
