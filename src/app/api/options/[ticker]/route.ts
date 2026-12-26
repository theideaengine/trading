import { NextRequest } from "next/server";
import YahooFinance from "yahoo-finance2";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { routeLogger as logger } from "@/lib/routeLogger";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

interface OptionContract {
  strike: number;
  lastPrice: number;
  change: number;
  percentChange: number;
  volume: number;
  openInterest: number;
  impliedVolatility: number;
  inTheMoney: boolean;
  expiration: string;
}

interface OptionsChainResponse {
  expiryDates: string[];
  calls: OptionContract[];
  puts: OptionContract[];
  underlyingPrice: number;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> },
) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  const { ticker } = await params;
  const upperTicker = ticker.toUpperCase();

  if (!/^[A-Z]{1,5}$/.test(upperTicker)) {
    return apiError("Invalid ticker symbol", 400);
  }

  const dateParam = request.nextUrl.searchParams.get("date");
  const cacheKey = dateParam
    ? `yf:options:${upperTicker}:${dateParam}`
    : `yf:options:${upperTicker}`;

  try {
    const cached = await getCached<OptionsChainResponse>(cacheKey);
    if (cached) return apiSuccess(cached);

    const options = dateParam
      ? await yahooFinance.options(upperTicker, {
          date: new Date(dateParam),
        })
      : await yahooFinance.options(upperTicker);

    if (!options || !options.options || options.options.length === 0) {
      return apiError("No options data available for this ticker", 404);
    }

    const chain = options.options[0];
    const underlyingPrice = options.quote.regularMarketPrice ?? 0;

    const expiryDates = options.expirationDates.map(
      (d) => new Date(d).toISOString().split("T")[0],
    );

    const mapContract = (
      c: (typeof chain.calls)[number],
      expDate: string,
    ): OptionContract => ({
      strike: c.strike,
      lastPrice: c.lastPrice ?? 0,
      change: c.change ?? 0,
      percentChange: c.percentChange ?? 0,
      volume: c.volume ?? 0,
      openInterest: c.openInterest ?? 0,
      impliedVolatility: c.impliedVolatility ?? 0,
      inTheMoney: c.inTheMoney ?? false,
      expiration: expDate,
    });

    const expiration = new Date(chain.expirationDate)
      .toISOString()
      .split("T")[0];

    const calls = chain.calls.map((c) => mapContract(c, expiration));
    const puts = chain.puts.map((p) => mapContract(p, expiration));

    const data: OptionsChainResponse = {
      expiryDates,
      calls,
      puts,
      underlyingPrice,
    };

    await setCache(cacheKey, data, TTL.QUOTE);

    return apiSuccess(data);
  } catch (error) {
    logger.error("Options chain fetch error", {
      ticker: upperTicker,
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch options chain", 500);
  }
}
