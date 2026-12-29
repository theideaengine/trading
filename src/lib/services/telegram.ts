import { logger } from "../logger";
import { formatPrice } from "../formatCurrency";

const TELEGRAM_API = "https://api.telegram.org";

/**
 * Send a Telegram notification message.
 * Graceful failure — logs error, never throws.
 */
export async function sendAlert(message: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    logger.warn(
      "Telegram not configured — TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing",
    );
    return false;
  }

  try {
    const res = await fetch(`${TELEGRAM_API}/bot${token}/sendMessage`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: "HTML",
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      logger.error("Telegram API error", { status: res.status, body });
      return false;
    }

    logger.info("Telegram alert sent", { chatId });
    return true;
  } catch (error) {
    logger.error("Telegram send failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Format a price alert message for Telegram.
 */
export function formatAlertMessage(
  ticker: string,
  condition: string,
  threshold: number,
  currentPrice: number,
  currency: string = "",
): string {
  const conditionLabels: Record<string, string> = {
    PRICE_ABOVE: "price rose above",
    PRICE_BELOW: "price fell below",
    PCT_CHANGE_UP: "daily change exceeded +",
    PCT_CHANGE_DOWN: "daily change exceeded -",
    PORTFOLIO_VALUE_ABOVE: "portfolio value above",
    PORTFOLIO_VALUE_BELOW: "portfolio value below",
    EARNINGS_IN_DAYS: "earnings within",
  };

  const label = conditionLabels[condition] || condition;
  const thresholdStr = condition.startsWith("PCT_")
    ? `${threshold}%`
    : formatPrice(threshold, currency);

  return [
    `<b>Alert: ${ticker}</b>`,
    `${label} ${thresholdStr}`,
    `Current: ${formatPrice(currentPrice, currency)}`,
    `Time: ${new Date().toISOString().replace("T", " ").slice(0, 19)} UTC`,
  ].join("\n");
}

/**
 * Earnings-date reminder (EARNINGS_IN_DAYS). Informational only.
 */
export function formatEarningsMessage(
  ticker: string,
  day: string,
  days: number,
  estimated: boolean,
): string {
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  return [
    `<b>Earnings: ${ticker}</b>`,
    `Next report ${when} (${day})${estimated ? " · estimated date" : ""}`,
    `Time: ${new Date().toISOString().replace("T", " ").slice(0, 19)} UTC`,
  ].join("\n");
}
