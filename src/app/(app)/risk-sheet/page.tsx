"use client";

/** /risk-sheet — risk facts for the book: one answer line, the sleeve table
 * (subtotals + book total), holdings paged by sleeve, concentration footer.
 * Facts and levels only; no recommendations. */

import { useEffect, useMemo, useState } from "react";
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
import { Shield } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { Basis, HoldingRow, RiskSheet, SleeveRow } from "@/lib/services/risk/types";
import { dayMonth, dayMonthYear, money as formatMoney, moneyK as formatMoneyK, monthYear, num, pct, years } from "@/lib/services/risk/format";
import { useMoney } from "@/components/ui/BaseCurrency";
import {
  AnswerLine,
  FactsOnly,
  Notes,
  PageTitle,
  Pager,
  PendingPanel,
  ProxyTag,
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
} from "./_components/RiskUi";

export default function RiskSheetPage() {
  const { ready: sheet, pending, refresh, error, loading, reload } = useRiskData<RiskSheet>(
    "/api/risk/sheet",
    "sheet",
  );
  const { busy, msg, start } = useRefresh(reload);
  const [page, setPage] = useState(0);
  const sleeves = useMemo(() => sheet?.sleeves ?? [], [sheet]);
  useEffect(() => {
    if (page >= sleeves.length) setPage(0);
  }, [page, sleeves.length]);

  return (
    <>
      <RiskPage>
        <PageTitle icon={<Shield sx={{ fontSize: 30 }} />} title="Risk sheet" />

        {error && (
          <MuiAlert severity="error" sx={{ mb: 2 }}>
            {error}
          </MuiAlert>
        )}
        {!sheet && pending && <PendingPanel pending={pending} />}
        {!sheet && !pending && loading && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Computing the risk sheet" />
          </Box>
        )}

        {sheet && (
          <>
            <AnswerLine>{answerText(sheet)}</AnswerLine>
            <StatusLine
              items={asOfItems({
                pricesAsOf: sheet.pricesAsOf,
                bookAsOf: sheet.book.asOf,
                extra: [`risk window ${dayMonthYear(sheet.windows.weeklyFrom)} – ${dayMonthYear(sheet.windows.weeklyTo)} (${sheet.windows.weeks} weeks)`],
              })}
              refresh={refresh}
              onRefresh={() => start(false)}
              busy={busy}
              msg={msg}
            />
            {sheet.book.kind === "actual" && (
              <MuiAlert severity="warning" sx={{ mb: 2 }}>
                {sheet.book.notes.join(" ")}
              </MuiAlert>
            )}

            <SleeveTable sheet={sheet} />

            <HoldingsTable sheet={sheet} page={page} setPage={setPage} />

            <ConcentrationTable sheet={sheet} />

            <Section title="How these numbers are made">
              <Notes
                title="Method"
                items={[
                  `${sheet.book.currency} value = Yahoo adjusted close ÷ ECB reference rate for the same day, crossed through the euro for pounds and dollars (pence-quoted London lines divided by 100).`,
                  `Vol, beta and risk share: weekly (Friday) log returns in ${sheet.book.currency} over the last ${sheet.windows.weeks} weeks; risk share = each line's share of book variance (Euler), so the shares add to 100%.`,
                  `Drawdowns on daily ${sheet.book.currency} prices. A line with less history than a column needs uses its sleeve proxy for that column and carries the PROXY tag; "partly on proxy" = under ${sheet.answer.proxyThresholdYears} years of own history.`,
                  "Replay = today's weights through each episode: worst entry day to worst later day inside the window (same method as the 22 Sep research).",
                  "Sleeve and book max drawdown: constant weights rebalanced daily on own history spliced onto the proxy before it existed.",
                ]}
              />
              <Notes
                title="Data flags"
                items={[
                  ...sheet.flags.map((f) => `${f.symbol}: ${f.message}`),
                  ...sheet.holdings.flatMap((h) => h.dataNotes.map((n) => `${h.ticker ?? h.label}: ${n}`)),
                ]}
              />
              <FactsOnly />
            </Section>
          </>
        )}
      </RiskPage>
    </>
  );
}

function answerText(s: RiskSheet): string {
  const money = (n: number | null | undefined) => formatMoney(n, s.book.currency);
  const moneyK = (n: number | null | undefined) => formatMoneyK(n, s.book.currency);
  const a = s.answer;
  const parts = [`Book ${money(a.totalValue)}`];
  if (a.worstReplay)
    parts.push(
      `worst replay ${a.worstReplay.name} ${moneyK(a.worstReplay.value)} (${pct(a.worstReplay.pct)}, ${pct(a.worstReplay.ownPct, 0)} of book on own history)`,
    );
  if (a.replay2022) parts.push(`2022-type ${moneyK(a.replay2022.value)}`);
  if (a.topRisk) parts.push(`${a.topRisk.sleeve} ${pct(a.topRisk.weight, 0)} of money / ${pct(a.topRisk.riskShare, 0)} of risk`);
  parts.push(
    a.linesOnProxy === 0
      ? `every line has ${a.proxyThresholdYears}+ years of own history`
      : `${a.linesOnProxy} ${a.linesOnProxy === 1 ? "line" : "lines"} partly on proxy history (under ${a.proxyThresholdYears} years own)`,
  );
  return parts.join(" · ");
}

/* ------------------------------------------------------------------ */
/* Sleeves                                                             */
/* ------------------------------------------------------------------ */

function DdCell({ dd, sx }: { dd: SleeveRow["maxDd"]; sx: object }) {
  return (
    <TableCell align="right" sx={sx}>
      {dd ? (
        <>
          <Box component="span" sx={{ color: tone(dd.dd), fontWeight: 600 }}>
            {pct(dd.dd)}
          </Box>
          <Typography component="span" variant="caption" sx={{ display: "block", color: themeColors.textMuted }}>
            {monthYear(dd.peakDate)} → {monthYear(dd.troughDate)} · since {monthYear(dd.since)}
          </Typography>
        </>
      ) : (
        "—"
      )}
    </TableCell>
  );
}

function SleeveTable({ sheet }: { sheet: RiskSheet }) {
  const { currency, money } = useMoney();
  const rows = sheet.sleeves;
  const worst = sheet.worstEpisodeName ?? "worst replay";
  return (
    <Section title="Sleeves">
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Sleeves: money, risk share, drawdown and worst replay">
          <TableHead>
            <TableRow>
              <TableCell sx={headSx} scope="col">Sleeve</TableCell>
              <TableCell sx={headSx} align="right" scope="col">{currency}</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Weight</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Risk share</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Sleeve max drawdown ({currency})</TableCell>
              <TableCell sx={headSx} align="right" scope="col">In worst replay<br />({worst})</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Lines</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Partly on proxy</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((s) => (
              <TableRow key={s.sleeve} hover>
                <TableCell component="th" scope="row" sx={{ ...cellSx, fontWeight: 600 }}>
                  {s.sleeve}
                  <Typography component="span" variant="caption" sx={{ display: "block", color: themeColors.textMuted }}>
                    proxy: {s.proxyLabel}
                  </Typography>
                </TableCell>
                <TableCell align="right" sx={cellSx}>{money(s.value)}</TableCell>
                <TableCell align="right" sx={cellSx}>{pct(s.weight)}</TableCell>
                <TableCell
                  align="right"
                  sx={{ ...cellSx, fontWeight: s.riskShare > s.weight * 1.25 ? 800 : 500, color: s.riskShare > s.weight * 1.25 ? themeColors.clayDeep : undefined }}
                >
                  {pct(s.riskShare)}
                </TableCell>
                <DdCell dd={s.maxDd} sx={cellSx} />
                <TableCell align="right" sx={{ ...cellSx, color: tone(s.worstReplayValue) }}>{money(s.worstReplayValue)}</TableCell>
                <TableCell align="right" sx={cellSx}>{s.lines}</TableCell>
                <TableCell align="right" sx={cellSx}>{s.onProxy || "—"}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell component="th" scope="row" sx={totalSx}>Book total</TableCell>
              <TableCell align="right" sx={totalSx}>{money(sheet.total.value)}</TableCell>
              <TableCell align="right" sx={totalSx}>{pct(sheet.total.weight)}</TableCell>
              <TableCell align="right" sx={totalSx}>{pct(sheet.total.riskShare)}</TableCell>
              <DdCell dd={sheet.total.maxDd} sx={totalSx} />
              <TableCell align="right" sx={{ ...totalSx, color: tone(sheet.total.worstReplayValue) }}>{money(sheet.total.worstReplayValue)}</TableCell>
              <TableCell align="right" sx={totalSx}>{sheet.total.lines}</TableCell>
              <TableCell align="right" sx={totalSx}>{sheet.total.onProxy}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
        Risk share in bold where it exceeds the money weight by more than a quarter.
      </Typography>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Holdings (paged by sleeve)                                          */
/* ------------------------------------------------------------------ */

const W1 = 138;
const W2 = 86;
const W3 = 62;

function P({ basis, h, what }: { basis: Basis; h: HoldingRow; what: string }) {
  if (basis !== "proxy") return null;
  return <ProxyTag title={`${what} computed on ${h.proxyLabel} — ${h.ticker ?? h.label} has ${years(h.ownYears)} of own history`} />;
}

function Sub({ children }: { children: React.ReactNode }) {
  return (
    <Typography component="span" variant="caption" sx={{ display: "block", color: themeColors.textMuted, lineHeight: 1.25 }}>
      {children}
    </Typography>
  );
}

function HoldingRowView({ h }: { h: HoldingRow }) {
  const { money } = useMoney();
  const cash = h.riskBasis === "cash";
  const dd = h.maxDd.value;
  const cur = h.currentDd.value;
  const w5 = h.worst5y.value;
  return (
    <TableRow hover>
      <TableCell component="th" scope="row" sx={{ ...cellSx, ...sticky(0, W1), whiteSpace: "normal" }}>
        <Box component="span" sx={{ fontWeight: 600 }}>
          {h.ticker ?? "Cash"}
        </Box>
        <Sub>
          {h.valuation
            ? `${num(h.valuation.shares, h.valuation.shares % 1 ? 2 : 0)} sh · ${h.valuation.source === "latest close" && h.valuation.priceDate ? dayMonth(h.valuation.priceDate) : h.valuation.source}`
            : h.label}
        </Sub>
      </TableCell>
      <TableCell align="right" sx={{ ...cellSx, ...sticky(W1, W2) }}>
        {money(h.value)}
      </TableCell>
      <TableCell align="right" sx={{ ...cellSx, ...sticky(W1 + W2, W3), borderRight: `1px solid ${themeColors.line}` }}>
        {pct(h.weight)}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {cash ? "—" : dd ? (
          <>
            <Box component="span" sx={{ color: tone(dd.dd), fontWeight: 600 }}>{pct(dd.dd)}</Box>
            <P basis={h.maxDd.basis} h={h} what="Max drawdown" />
            <Sub>
              {monthYear(dd.peakDate)} → {monthYear(dd.troughDate)}
            </Sub>
          </>
        ) : "n/a"}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {cash || !dd ? "—" : (
          <>
            {years(dd.underwaterYears)}
            <Sub>{dd.recovered ? `recovered ${monthYear(dd.recoveryDate)}` : "not recovered"}</Sub>
          </>
        )}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {cash || !cur ? "—" : (
          <>
            <Box component="span" sx={{ color: tone(cur.dd) }}>{pct(cur.dd)}</Box>
            <P basis={h.currentDd.basis} h={h} what="Drawdown from high" />
            <Sub>high {monthYear(cur.athDate)}</Sub>
          </>
        )}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {cash ? "—" : w5 ? (
          <>
            <Box component="span" sx={{ color: tone(w5.total) }}>{pct(w5.total)}</Box>
            <P basis={h.worst5y.basis} h={h} what="Worst 5-year return" />
            <Sub>
              {pct(w5.perYear)} p.a. · to {monthYear(w5.endDate)}
            </Sub>
          </>
        ) : "n/a"}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {cash ? "0%" : pct(h.vol1y.value)}
        {!cash && <P basis={h.vol1y.basis} h={h} what="1-year volatility" />}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {num(h.betaMsciw.value)}
        {!cash && <P basis={h.betaMsciw.basis} h={h} what="Beta vs MSCI World" />}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {num(h.betaSpx.value)}
        {!cash && <P basis={h.betaSpx.basis} h={h} what="Beta vs S&P 500" />}
      </TableCell>
      <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>
        {pct(h.riskShare)}
        {!cash && <P basis={h.riskBasis} h={h} what="Risk share" />}
      </TableCell>
      <TableCell align="right" sx={{ ...cellSx, color: tone(h.replay2022Value) }}>
        {money(h.replay2022Value)}
        {!cash && <P basis={h.replay2022Basis} h={h} what="2022 replay" />}
      </TableCell>
      <TableCell sx={cellSx}>
        {h.nextEvent ? (
          <>
            {dayMonthYear(h.nextEvent.date)}
            <Sub>
              {h.nextEvent.kind === "earnings" ? (h.nextEvent.estimate ? "earnings · est." : "earnings · confirmed") : "ex-dividend"}
            </Sub>
          </>
        ) : (
          "—"
        )}
      </TableCell>
      <TableCell sx={cellSx}>
        {cash ? "cash" : years(h.ownYears)}
        {!cash && h.proxyColumns.length > 0 && (
          <ProxyTag title={`${h.proxyLabel} used for: ${h.proxyColumns.join(", ")}`} />
        )}
        {!cash && <Sub>{h.ownFrom ? `since ${monthYear(h.ownFrom)}` : "no own data"}</Sub>}
      </TableCell>
    </TableRow>
  );
}

function SumRow({ label, rows, sheet, sx, sleeve }: { label: string; rows: HoldingRow[]; sheet: RiskSheet; sx: object; sleeve?: SleeveRow }) {
  const { money } = useMoney();
  const e = rows.reduce((a, h) => a + h.value, 0);
  const w = rows.reduce((a, h) => a + h.weight, 0);
  const rs = rows.reduce((a, h) => a + h.riskShare, 0);
  const r22 = rows.reduce((a, h) => a + (h.replay2022Value ?? 0), 0);
  const dd = sleeve ? sleeve.maxDd : sheet.total.maxDd;
  return (
    <TableRow>
      <TableCell component="th" scope="row" sx={{ ...sx, ...sticky(0, W1), background: themeColors.sand }}>
        {label}
      </TableCell>
      <TableCell align="right" sx={{ ...sx, ...sticky(W1, W2), background: themeColors.sand }}>{money(e)}</TableCell>
      <TableCell align="right" sx={{ ...sx, ...sticky(W1 + W2, W3), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }}>{pct(w)}</TableCell>
      <TableCell align="right" sx={sx}>
        {dd ? (
          <>
            <Box component="span" sx={{ color: tone(dd.dd) }}>{pct(dd.dd)}</Box>
            <Sub>
              {monthYear(dd.peakDate)} → {monthYear(dd.troughDate)}
            </Sub>
          </>
        ) : "—"}
      </TableCell>
      <TableCell align="right" sx={sx}>{dd ? years(dd.underwaterYears) : "—"}</TableCell>
      <TableCell sx={sx} />
      <TableCell sx={sx} />
      <TableCell sx={sx} />
      <TableCell sx={sx} />
      <TableCell sx={sx} />
      <TableCell align="right" sx={sx}>{pct(rs)}</TableCell>
      <TableCell align="right" sx={{ ...sx, color: tone(r22) }}>{money(r22)}</TableCell>
      <TableCell sx={sx} />
      <TableCell sx={sx} />
    </TableRow>
  );
}

function HoldingsTable({ sheet, page, setPage }: { sheet: RiskSheet; page: number; setPage: (i: number) => void }) {
  const { currency } = useMoney();
  const sleeves = sheet.sleeves;
  const current = sleeves[Math.min(page, Math.max(0, sleeves.length - 1))];
  const rows = sheet.holdings.filter((h) => h.sleeve === current?.sleeve);
  if (!current) return null;
  return (
    <Section
      title="Holdings"
      right={<Pager index={Math.min(page, sleeves.length - 1)} count={sleeves.length} label={current.sleeve} onChange={setPage} />}
    >
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label={`Holdings in ${current.sleeve}`} sx={{ borderCollapse: "separate", borderSpacing: 0 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ ...headSx, ...sticky(0, W1, 3), background: themeColors.sand }} scope="col">Ticker</TableCell>
              <TableCell sx={{ ...headSx, ...sticky(W1, W2, 3), background: themeColors.sand }} align="right" scope="col">{currency}</TableCell>
              <TableCell sx={{ ...headSx, ...sticky(W1 + W2, W3, 3), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }} align="right" scope="col">Weight</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Max drawdown<br />({currency}) peak → trough</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Time<br />underwater</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Now vs<br />all-time high</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Worst 5y<br />return ({currency})</TableCell>
              <TableCell sx={headSx} align="right" scope="col">1y vol</TableCell>
              <TableCell sx={headSx} align="right" scope="col">β MSCI<br />World</TableCell>
              <TableCell sx={headSx} align="right" scope="col">β S&P 500</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Risk<br />share</TableCell>
              <TableCell sx={headSx} align="right" scope="col">2022<br />replay {currency}</TableCell>
              <TableCell sx={headSx} scope="col">Next<br />earnings</TableCell>
              <TableCell sx={headSx} scope="col">Own<br />history</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((h) => (
              <HoldingRowView key={h.key} h={h} />
            ))}
            <SumRow label="Sleeve subtotal" rows={rows} sheet={sheet} sx={subtotalSx} sleeve={current} />
            <SumRow label="Book total" rows={sheet.holdings} sheet={sheet} sx={totalSx} />
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
        ‹ › or the arrow keys move between sleeves. The first three columns stay put when the table scrolls sideways.
      </Typography>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Concentration footer                                                */
/* ------------------------------------------------------------------ */

function ConcentrationTable({ sheet }: { sheet: RiskSheet }) {
  const { currency } = useMoney();
  return (
    <Section title="Concentration">
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Concentration measures">
          <TableHead>
            <TableRow>
              <TableCell sx={headSx} scope="col">Counted by</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Effective lines<br />by weight (1/HHI)</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Effective bets<br />by risk (1/ΣRC²)</TableCell>
              <TableCell sx={headSx} align="right" scope="col">DR²</TableCell>
              <TableCell sx={headSx} align="right" scope="col">Book vol<br />(3y weekly, {currency})</TableCell>
              <TableCell sx={headSx} scope="col">Largest risk sleeve</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {sheet.concentration.map((c) => (
              <TableRow key={c.level} hover>
                <TableCell component="th" scope="row" sx={{ ...cellSx, fontWeight: 600 }}>{c.level}</TableCell>
                <TableCell align="right" sx={cellSx}>{num(c.effectiveByWeight, 1)}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, fontWeight: 600 }}>{num(c.effectiveByRisk, 2)}</TableCell>
                <TableCell align="right" sx={cellSx}>{num(c.dr2, 2)}</TableCell>
                <TableCell align="right" sx={cellSx}>{pct(c.bookVol)}</TableCell>
                <TableCell sx={cellSx}>
                  {c.topSleeve ? `${c.topSleeve.sleeve}: ${pct(c.topSleeve.weight, 0)} of money, ${pct(c.topSleeve.riskShare, 1)} of risk` : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
        DR² = (Σ weight × own vol ÷ book vol)², roughly the number of independent bets. The proxies-only row is the 22 Sep
        research method (every line on its sleeve proxy) for comparison.
      </Typography>
    </Section>
  );
}
