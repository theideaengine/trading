import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getProfile, hasFmpKey } from "@/lib/services/fmp";
import { getListedQuote } from "@/lib/services/listedQuote";
import { listingCurrency, sameListing } from "@/lib/services/listing";
import { getRate } from "@/lib/services/forex";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { routeLogger as logger } from "@/lib/routeLogger";

interface PositionWithSector {
  ticker: string;
  shares: number;
  sector: string | null;
  industry: string | null;
}

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      include: { positions: true, trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] } },
    });

    // Aggregate positions by ticker, preserving DB sector info
    const holdingsMap = new Map<string, number>();
    const listings = new Map<string, string | null>();
    const brokerPrices = new Map<string, number>();
    const dbSectorMap = new Map<
      string,
      { sector: string | null; industry: string | null }
    >();

    for (const portfolio of portfolios) {
      for (const pos of portfolio.positions) {
        const p = pos as PositionWithSector;
        listings.set(p.ticker, listings.get(p.ticker) ?? listingCurrency(pos, portfolio.trades));
        if (pos.valueCurrency && pos.currentPrice) brokerPrices.set(p.ticker, pos.currentPrice);
        holdingsMap.set(p.ticker, (holdingsMap.get(p.ticker) || 0) + p.shares);
        // Use DB sector if available (first one wins for duplicate tickers)
        if (p.sector && !dbSectorMap.get(p.ticker)?.sector) {
          dbSectorMap.set(p.ticker, {
            sector: p.sector,
            industry: p.industry,
          });
        }
      }
    }

    const tickers = [...holdingsMap.keys()];
    if (tickers.length === 0) {
      return apiSuccess({ sectors: [], countries: [], totalMarketValue: 0, currency: await getBaseCurrency(userId), excluded: [] }, 200, { needsKey: !hasFmpKey() });
    }

    // Only fetch FMP profiles for tickers without DB sector data
    const tickersNeedingProfile = tickers.filter(
      (t) => !dbSectorMap.get(t)?.sector,
    );

    const [profiles, quotes] = await Promise.all([
      Promise.all(tickersNeedingProfile.map((t) => getProfile(t))),
      Promise.all(tickers.map((t) => getListedQuote(t, listings.get(t), brokerPrices.get(t)))),
    ]);

    // Build profile lookup for tickers that needed FMP
    const profileMap = new Map<
      string,
      Awaited<ReturnType<typeof getProfile>>
    >();
    tickersNeedingProfile.forEach((ticker, i) => {
      profileMap.set(ticker, profiles[i]);
    });

    // Build quote lookup
    const quoteMap = new Map<string, Awaited<ReturnType<typeof getListedQuote>>>();
    tickers.forEach((ticker, i) => {
      quoteMap.set(ticker, quotes[i]);
    });

    // Build breakdown data
    const sectorMap = new Map<
      string,
      { holdings: number; marketValue: number; tickers: string[] }
    >();
    const countryMap = new Map<
      string,
      { holdings: number; marketValue: number; tickers: string[] }
    >();
    // Every value is converted to the base currency before it is added; a ticker whose currency has no rate is left out and named.
    const base = await getBaseCurrency(userId);
    const quoteCurrencies = [...new Set(tickers.map((t) => quoteMap.get(t)?.currency || "USD"))];
    const rates = new Map<string, number | null>();
    await Promise.all(quoteCurrencies.map(async (c) => rates.set(c, await getRate(c, base))));
    const excluded: string[] = [];
    let totalMarketValue = 0;

    for (const ticker of tickers) {
      const profile = profileMap.get(ticker);
      const quote = quoteMap.get(ticker);
      const dbSector = dbSectorMap.get(ticker);
      const shares = holdingsMap.get(ticker) || 0;
      // The profile's price is the US listing's: only for a holding that trades in dollars.
      const price = quote?.price || (sameListing("USD", listings.get(ticker)) ? profile?.price : 0) || 0;
      const rate = rates.get(quote?.currency || "USD") ?? null;
      if (rate === null || !price) excluded.push(ticker);
      const marketValue = rate === null ? 0 : shares * price * rate;

      totalMarketValue += marketValue;

      // Prefer DB sector, fall back to FMP profile
      const sector = dbSector?.sector || profile?.sector || "Unknown";
      const country = profile?.country || "Unknown";

      // Sector
      const sectorEntry = sectorMap.get(sector) || {
        holdings: 0,
        marketValue: 0,
        tickers: [],
      };
      sectorEntry.holdings++;
      sectorEntry.marketValue += marketValue;
      sectorEntry.tickers.push(ticker);
      sectorMap.set(sector, sectorEntry);

      // Country
      const countryEntry = countryMap.get(country) || {
        holdings: 0,
        marketValue: 0,
        tickers: [],
      };
      countryEntry.holdings++;
      countryEntry.marketValue += marketValue;
      countryEntry.tickers.push(ticker);
      countryMap.set(country, countryEntry);
    }

    const sectors = [...sectorMap.entries()]
      .map(([name, data]) => ({
        name,
        holdings: data.holdings,
        marketValue: data.marketValue,
        percentage:
          totalMarketValue > 0
            ? (data.marketValue / totalMarketValue) * 100
            : 0,
        tickers: data.tickers,
      }))
      .sort((a, b) => b.marketValue - a.marketValue);

    const countries = [...countryMap.entries()]
      .map(([name, data]) => ({
        name,
        holdings: data.holdings,
        marketValue: data.marketValue,
        percentage:
          totalMarketValue > 0
            ? (data.marketValue / totalMarketValue) * 100
            : 0,
        tickers: data.tickers,
      }))
      .sort((a, b) => b.marketValue - a.marketValue);

    return apiSuccess({ sectors, countries, totalMarketValue, currency: base, excluded }, 200, { needsKey: !hasFmpKey() });
  } catch (error) {
    logger.error("Portfolio breakdown failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to load breakdown", 500);
  }
}
