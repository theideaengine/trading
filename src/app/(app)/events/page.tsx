"use client";

/** /events — earnings and dividends over the next 12 months, month by month
 * (‹ ›), with the amounts at stake: position, median and worst past one-day
 * earnings moves, and dividends in the base currency. */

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
  Tooltip,
  Typography,
} from "@mui/material";
import { EventNote } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { EventMonth, EventRow, EventsResult } from "@/lib/services/risk/events";
import type { RiskSheet } from "@/lib/services/risk/types";
import { currencySign, dayMonth, dayMonthYear, money as formatMoney, monthYear, pct } from "@/lib/services/risk/format";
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
  tone,
  totalSx,
  useRefresh,
  useRiskData,
} from "../risk-sheet/_components/RiskUi";

type Events = EventsResult & { book: RiskSheet["book"] };

/** €2.35 below 10, whole amounts above, in the base currency. */
function smallAmount(n: number | null | undefined, ccy: string): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 10 || n === 0) return formatMoney(n, ccy);
  return `${n < 0 ? "−" : ""}${currencySign(ccy)}${Math.abs(n).toFixed(2)}`;
}

export default function EventsPage() {
  const { currency } = useMoney();
  const { ready: ev, pending, refresh, error, loading, reload } = useRiskData<Events>(`/api/risk/events`, "events");
  const { busy, msg, start } = useRefresh(reload);
  const [page, setPage] = useState(0);

  return (
    <>
      <RiskPage>
        <PageTitle
          icon={<EventNote sx={{ fontSize: 30 }} />}
          title="Events"
        />
        {error && <MuiAlert severity="error" sx={{ mb: 2 }}>{error}</MuiAlert>}
        {!ev && pending && <PendingPanel pending={pending} />}
        {!ev && !pending && loading && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
            <CircularProgress aria-label="Loading events" />
          </Box>
        )}
        {ev && (
          <>
            <AnswerLine>{answerText(ev)}</AnswerLine>
            <StatusLine
              items={asOfItems({
                pricesAsOf: null,
                bookAsOf: ev.book.asOf,
                extra: [`${dayMonthYear(ev.from)} – ${dayMonthYear(ev.to)}`, `earnings moves over the last ${ev.params.lastN} reports`],
              })}
              refresh={refresh}
              onRefresh={() => start(false)}
              busy={busy}
              msg={msg}
            />
            {ev.book.kind === "actual" && <MuiAlert severity="warning" sx={{ mb: 2 }}>{ev.book.notes.join(" ")}</MuiAlert>}
            <MonthTable ev={ev} page={page} setPage={setPage} />
            <YearTable ev={ev} onPick={setPage} />
            <Section title="How these numbers are made">
              <Notes
                title="Method"
                items={[
                  "Next earnings date and whether it is confirmed or estimated: Yahoo calendar. Later quarters are projected from last year's release dates + 52 weeks and marked projected.",
                  "Past earnings dates: SEC EDGAR 8-K item 2.02 acceptance times for US filers; Yahoo's last four report dates otherwise. Filings within 45 days of each other count once (delivery numbers and pre-announcements use the same item).",
                  "One-day move: after-the-close releases → next day's close vs that day's; before the open → that day's close vs the prior close. Median of the absolute moves and the worst (most negative) move.",
                  `${currency} at median = position × median move taken as a fall; ${currency} at worst = position × worst move. Moves are in the listing currency.`,
                  `Dividends: amount per share of the last payment (announced ex-date) or last year's same payment + 52 weeks (projected). Amounts are before any tax. Amounts sit on the ex-dividend row.`,
                ]}
              />
              <Notes title="Data flags" items={[...ev.flags, ...(refresh?.notes ?? [])]} />
              <FactsOnly />
            </Section>
          </>
        )}
      </RiskPage>
    </>
  );
}

function answerText(ev: Events): string {
  const currency = ev.book.currency;
  const money = (n: number | null | undefined) => formatMoney(n, currency);
  const a = ev.answer;
  const parts = [
    a.earnings
      ? `Next ${a.days} days: ${a.earnings} earnings on ${money(a.positionValue)} of positions (${a.tickers.join(", ")}); if each repeated its worst post-earnings day of the last ${ev.params.lastN} reports: ${money(a.valueAtWorst)}`
      : `Next ${a.days} days: no earnings on the book's positions`,
    `dividends over 12 months ${smallAmount(a.dividends12m, currency)}`,
  ];
  return parts.join(" · ");
}

const kindLabel: Record<EventRow["kind"], string> = {
  earnings: "Earnings",
  "ex-dividend": "Ex-dividend",
  "dividend payment": "Dividend payment",
};

function MonthTable({ ev, page, setPage }: { ev: Events; page: number; setPage: (i: number) => void }) {
  const { money, currency } = useMoney();
  const p = Math.min(page, ev.months.length - 1);
  const m: EventMonth = ev.months[p];
  const W1 = 70;
  const W2 = 64;
  const W3 = 92;
  const statusColor = (s: EventRow["status"]) =>
    s === "confirmed" || s === "announced" ? themeColors.olive : s === "estimated" ? themeColors.warning : themeColors.textMuted;
  return (
    <Section title="By month" right={<Pager index={p} count={ev.months.length} label={monthYear(`${m.month}-01`)} onChange={setPage} what="month" />}>
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label={`Events in ${monthYear(`${m.month}-01`)}`} sx={{ borderCollapse: "separate", borderSpacing: 0 }}>
          <TableHead>
            <TableRow>
              <TableCell scope="col" sx={{ ...headSx, ...sticky(0, W1, 3), background: themeColors.sand }}>Date</TableCell>
              <TableCell scope="col" sx={{ ...headSx, ...sticky(W1, W2, 3), background: themeColors.sand }}>Session</TableCell>
              <TableCell scope="col" sx={{ ...headSx, ...sticky(W1 + W2, W3, 3), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }}>Ticker</TableCell>
              <TableCell scope="col" sx={headSx}>Event</TableCell>
              <TableCell scope="col" sx={headSx}>Status</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>{currency} position</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Median<br />|1-day move|</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Worst<br />1-day move</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>{currency} at<br />median</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>{currency} at<br />worst</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Dividend {currency}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {m.rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={11} sx={{ ...cellSx, color: themeColors.textMuted }}>No earnings or dividend dates for the book this month.</TableCell>
              </TableRow>
            )}
            {m.rows.map((r) => (
              <TableRow key={r.key} hover>
                <TableCell sx={{ ...cellSx, ...sticky(0, W1), fontWeight: 600 }}>{dayMonth(r.date)}</TableCell>
                <TableCell sx={{ ...cellSx, ...sticky(W1, W2) }}>
                  {r.session ? (
                    <Tooltip title={r.sessionNote ?? ""}>
                      <span>{r.session === "post" ? "post" : r.session === "pre" ? "pre" : "intraday"}</span>
                    </Tooltip>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell component="th" scope="row" sx={{ ...cellSx, ...sticky(W1 + W2, W3), fontWeight: 600, borderRight: `1px solid ${themeColors.line}` }}>
                  {r.ticker}
                </TableCell>
                <TableCell sx={cellSx}>{kindLabel[r.kind]}</TableCell>
                <TableCell sx={{ ...cellSx, color: statusColor(r.status), fontWeight: 600 }}>
                  <Tooltip title={r.statusNote}>
                    <span>{r.status}</span>
                  </Tooltip>
                </TableCell>
                <TableCell align="right" sx={cellSx}>{money(r.positionValue)}</TableCell>
                <TableCell align="right" sx={cellSx}>
                  {r.moves ? (
                    <Tooltip title={`${r.moves.n} reports ${r.moves.from} → ${r.moves.to} · ${r.moves.source}`}>
                      <span>
                        {pct(r.moves.medianAbs)}
                        <Box component="span" sx={{ color: themeColors.textMuted, fontSize: "0.75rem" }}> n={r.moves.n}</Box>
                      </span>
                    </Tooltip>
                  ) : r.kind === "earnings" ? "n/a" : "—"}
                </TableCell>
                <TableCell align="right" sx={{ ...cellSx, color: tone(r.moves?.worst) }}>{r.moves ? pct(r.moves.worst) : r.kind === "earnings" ? "n/a" : "—"}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, color: tone(r.valueAtMedian) }}>{money(r.valueAtMedian)}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, color: tone(r.valueAtWorst), fontWeight: 600 }}>{money(r.valueAtWorst)}</TableCell>
                <TableCell align="right" sx={cellSx}>
                  {r.grossValue != null ? (
                    <Tooltip title={r.perShare != null ? `${r.perShare} ${r.currency} per share` : ""}>
                      <span>{smallAmount(r.grossValue, currency)}</span>
                    </Tooltip>
                  ) : "—"}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell sx={{ ...totalSx, ...sticky(0, W1), background: themeColors.sand }} />
              <TableCell sx={{ ...totalSx, ...sticky(W1, W2), background: themeColors.sand }} />
              <TableCell component="th" scope="row" sx={{ ...totalSx, ...sticky(W1 + W2, W3), background: themeColors.sand, borderRight: `1px solid ${themeColors.line}` }}>
                Month total
              </TableCell>
              <TableCell sx={totalSx}>{m.totals.earnings} earnings</TableCell>
              <TableCell sx={totalSx} />
              <TableCell align="right" sx={totalSx}>{money(m.totals.earningsPositionValue)}</TableCell>
              <TableCell sx={totalSx} />
              <TableCell sx={totalSx} />
              <TableCell sx={totalSx} />
              <TableCell align="right" sx={{ ...totalSx, color: tone(m.totals.valueAtWorst) }}>{money(m.totals.valueAtWorst)}</TableCell>
              <TableCell align="right" sx={totalSx}>{smallAmount(m.totals.grossValue, currency)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
        Position value of earnings rows only in the month total. Dividends are before any tax. Hover a status for its source.
      </Typography>
    </Section>
  );
}

function YearTable({ ev, onPick }: { ev: Events; onPick: (i: number) => void }) {
  const { money, currency } = useMoney();
  const t = ev.months.reduce(
    (a, m) => ({
      earnings: a.earnings + m.totals.earnings,
      worst: a.worst + m.totals.valueAtWorst,
      gross: a.gross + m.totals.grossValue,
    }),
    { earnings: 0, worst: 0, gross: 0 },
  );
  return (
    <Section title="12 months at a glance">
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Events per month over the next 12 months">
          <TableHead>
            <TableRow>
              <TableCell scope="col" sx={headSx}>Month</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Earnings</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>{currency} reporting</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>{currency} at worst moves</TableCell>
              <TableCell scope="col" align="right" sx={headSx}>Dividends {currency}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {ev.months.map((m, i) => (
              <TableRow key={m.month} hover>
                <TableCell component="th" scope="row" sx={{ ...cellSx, fontWeight: 600 }}>
                  <Box component="button" onClick={() => onPick(i)} sx={{ all: "unset", cursor: "pointer", "&:focus-visible": { outline: `2px solid ${themeColors.clay}` } }}>
                    {monthYear(`${m.month}-01`)}
                  </Box>
                </TableCell>
                <TableCell align="right" sx={cellSx}>{m.totals.earnings || "—"}</TableCell>
                <TableCell align="right" sx={cellSx}>{m.totals.earningsPositionValue ? money(m.totals.earningsPositionValue) : "—"}</TableCell>
                <TableCell align="right" sx={{ ...cellSx, color: tone(m.totals.valueAtWorst) }}>{m.totals.valueAtWorst ? money(m.totals.valueAtWorst) : "—"}</TableCell>
                <TableCell align="right" sx={cellSx}>{m.totals.grossValue ? smallAmount(m.totals.grossValue, currency) : "—"}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell component="th" scope="row" sx={totalSx}>12-month total</TableCell>
              <TableCell align="right" sx={totalSx}>{t.earnings}</TableCell>
              <TableCell sx={totalSx} />
              <TableCell align="right" sx={{ ...totalSx, color: tone(t.worst) }}>{money(t.worst)}</TableCell>
              <TableCell align="right" sx={totalSx}>{smallAmount(t.gross, currency)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" sx={{ color: themeColors.textMuted, px: 0.5, display: "block", mt: 0.75 }}>
        Select a month to open it above. The value at worst moves adds each report&apos;s worst past day — it is not one event.
      </Typography>
    </Section>
  );
}
