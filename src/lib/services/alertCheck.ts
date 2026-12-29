import { prisma } from "@/lib/prisma";
import { getQuote } from "@/lib/services/yahooFinance";
import { valueLive } from "@/lib/services/portfolioLive";
import { toPortfolioInput } from "@/lib/services/portfolioInput";
import { valueAlertHold } from "@/lib/services/overview";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { sendAlert, formatAlertMessage, formatEarningsMessage } from "@/lib/services/telegram";
import { earningsDue } from "@/lib/services/earningsAlert";
import { fetchEvents, loadEvents, mergeEventPayload, type EventPayload } from "@/lib/services/risk/data";
import { instrumentFor } from "@/lib/services/risk/instruments";
import { logger } from "@/lib/logger";

/**
 * The alert check behind `POST /api/alerts/check` (cron secret or session) and the
 * dashboard's refresh-on-open. Moved out of the route
 * unchanged so both callers run the same logic.
 */

const PORTFOLIO_CONDITIONS = ["PORTFOLIO_VALUE_ABOVE", "PORTFOLIO_VALUE_BELOW"];
const EARNINGS = "EARNINGS_IN_DAYS";
const EVENTS_MAX_AGE_MS = 24 * 3600_000;

/** Next-earnings calendars for the tickers, refreshed from Yahoo when the
 * cached row is older than 24 h. Funds/indices (no earnings) are left out. */
async function earningsCalendars(tickers: string[]): Promise<Map<string, EventPayload>> {
  const out = new Map<string, EventPayload>();
  const reporters = tickers.filter((t) => instrumentFor(t).earnings);
  if (!reporters.length) return out;
  const cached = await loadEvents(reporters);
  for (const t of reporters) {
    const row = cached.get(t);
    const fresh = row && Date.now() - Date.parse(row.fetchedAt) < EVENTS_MAX_AGE_MS;
    if (row && fresh) {
      out.set(t, row.payload);
      continue;
    }
    try {
      const payload = await fetchEvents(t, true);
      await mergeEventPayload(t, payload, true);
      out.set(t, { ...(row?.payload ?? {}), ...payload });
    } catch (e) {
      logger.warn("Earnings calendar refresh failed", {
        ticker: t,
        error: e instanceof Error ? e.message : String(e),
      });
      if (row) out.set(t, row.payload); // stale beats nothing; the date is re-checked next round
    }
  }
  return out;
}

/**
 * What a user's portfolios are worth in their base currency: the same valuation as the overview, cash included.
 * Null when any part cannot be valued (no price, no exchange rate, no account value): no alert on a partial figure.
 */
async function computePortfolioValue(userId: string): Promise<number | null> {
  const portfolios = await prisma.portfolio.findMany({
    where: { userId },
    include: { positions: true, trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] } },
  });
  const base = await getBaseCurrency(userId);
  const valued = await valueLive(portfolios.map((p) => toPortfolioInput(p)), base);
  const named = valued.portfolios.map((v, i) => ({ name: portfolios[i].name, value: v.value, exclusions: v.exclusions }));
  if (valueAlertHold(named) !== null) {
    logger.warn("Portfolio not fully valued — skipping portfolio-value alert this round", { userId });
    return null;
  }
  return valued.totals.value;
}

export interface AlertCheckResult {
  checked: number;
  triggered: number;
  alerts: Array<{
    id: string;
    ticker: string;
    condition: string;
    threshold: number;
    currentPrice: number;
  }>;
}

/**
 * Check active alerts against current prices. `userId` limits the round to that user's
 * alerts (refresh-on-open); omitted = every user's (the cron route).
 */
export async function checkAlerts(opts: { userId?: string; now?: Date } = {}): Promise<AlertCheckResult> {
  const now = opts.now ?? new Date();

  // Fetch active alerts that are either:
  // - Not triggered yet
  // - Triggered but cooldown has expired (for re-checking)
  const alerts = await prisma.alert.findMany({
    where: {
      isActive: true,
      ...(opts.userId ? { userId: opts.userId } : {}),
      OR: [
        { triggered: false },
        {
          triggered: true,
          triggeredAt: {
            lt: new Date(now.getTime() - 60 * 60 * 1000), // At least 1 hour ago as minimum
          },
        },
      ],
    },
  });

  if (alerts.length === 0) {
    return { checked: 0, triggered: 0, alerts: [] };
  }

  // Collect unique tickers (price-based alerts only — portfolio-value
  // alerts aggregate positions instead of quoting a single ticker)
  const tickers = [
    ...new Set(
      alerts
        .filter((a) => !PORTFOLIO_CONDITIONS.includes(a.condition) && a.condition !== EARNINGS)
        .map((a) => a.ticker),
    ),
  ];

  // Fetch quotes in parallel
  const quotes = await Promise.all(tickers.map((t) => getQuote(t)));
  const quoteMap = new Map<
    string,
    { price: number; changePercent: number; currency: string }
  >();
  quotes.forEach((q, i) => {
    if (q)
      quoteMap.set(tickers[i], {
        price: q.price,
        changePercent: q.changePercent,
        currency: q.currency,
      });
  });

  const calendars = await earningsCalendars([
    ...new Set(alerts.filter((a) => a.condition === EARNINGS).map((a) => a.ticker)),
  ]);

  // Memoize each owner's portfolio value within this check round.
  const portfolioValues = new Map<string, number | null>();

  const triggeredAlerts: AlertCheckResult["alerts"] = [];

  for (const alert of alerts) {
    const isPortfolioAlert = PORTFOLIO_CONDITIONS.includes(alert.condition);
    const isEarningsAlert = alert.condition === EARNINGS;
    const quote = isPortfolioAlert || isEarningsAlert ? null : quoteMap.get(alert.ticker);
    if (!isPortfolioAlert && !isEarningsAlert && !quote) continue;

    // Check cooldown for previously triggered alerts
    if (alert.triggered && alert.triggeredAt) {
      const cooldownMs = alert.cooldownMinutes * 60 * 1000;
      if (now.getTime() - alert.triggeredAt.getTime() < cooldownMs) {
        continue;
      }
    }

    let isTriggered = false;
    let currentValue = 0;
    let message: string | null = null;
    // The currency of the figures in the message: the share's own, or the base currency for a portfolio alert.
    let currency = quote?.currency ?? "";

    if (isEarningsAlert) {
      // ETFs / indices have no earnings calendar → never fire.
      const cal = calendars.get(alert.ticker);
      const due = cal
        ? earningsDue(cal.earningsDates, now, alert.threshold, cal.isEarningsDateEstimate)
        : null;
      if (due) {
        isTriggered = true;
        currentValue = due.days;
        message = formatEarningsMessage(alert.ticker, due.day, due.days, due.estimated);
      }
    } else if (isPortfolioAlert) {
      if (!portfolioValues.has(alert.userId)) {
        portfolioValues.set(
          alert.userId,
          await computePortfolioValue(alert.userId),
        );
      }
      const value = portfolioValues.get(alert.userId) ?? null;
      // FX rate unavailable — skip this alert this round (warning already
      // logged in computePortfolioValue). Never assume a 1.0 rate.
      if (value === null) continue;

      currentValue = value;
      currency = await getBaseCurrency(alert.userId);
      isTriggered =
        alert.condition === "PORTFOLIO_VALUE_ABOVE"
          ? value >= alert.threshold
          : value <= alert.threshold;
    } else if (quote) {
      currentValue = quote.price;
      switch (alert.condition) {
        case "PRICE_ABOVE":
          isTriggered = quote.price >= alert.threshold;
          break;
        case "PRICE_BELOW":
          isTriggered = quote.price <= alert.threshold;
          break;
        case "PCT_CHANGE_UP":
          isTriggered = quote.changePercent >= alert.threshold;
          break;
        case "PCT_CHANGE_DOWN":
          isTriggered = quote.changePercent <= -alert.threshold;
          break;
        default:
          break;
      }
    }

    if (isTriggered) {
      // Update alert in DB
      await prisma.alert.update({
        where: { id: alert.id },
        data: {
          triggered: true,
          triggeredAt: now,
          lastCheckedAt: now,
        },
      });

      // Send Telegram notification
      if (alert.notifyTelegram) {
        await sendAlert(
          message ??
            formatAlertMessage(
              alert.ticker,
              alert.condition,
              alert.threshold,
              currentValue,
              currency,
            ),
        );
      }

      triggeredAlerts.push({
        id: alert.id,
        ticker: alert.ticker,
        condition: alert.condition,
        threshold: alert.threshold,
        currentPrice: currentValue,
      });

      logger.info("Alert triggered", {
        alertId: alert.id,
        ticker: alert.ticker,
        condition: alert.condition,
        threshold: alert.threshold,
        currentPrice: currentValue,
      });
    } else {
      // Update lastCheckedAt
      await prisma.alert.update({
        where: { id: alert.id },
        data: { lastCheckedAt: now },
      });
    }
  }

  return {
    checked: alerts.length,
    triggered: triggeredAlerts.length,
    alerts: triggeredAlerts,
  };
}
