/* The rows of the positions CSV, valued like the portfolio page: every money column of a row is in the currency the
 * row names (the one its cost is kept in). A position without a price has empty cells, never a zero. */

import { getRate } from "./forex";
import { toPortfolioInput } from "./portfolioInput";
import { valueLive } from "./portfolioLive";

type Input = Parameters<typeof toPortfolioInput>[0];
type StoredPortfolio = Omit<Input, "positions"> & {
  positions: Array<Input["positions"][number] & { sector: string | null; industry: string | null }>;
};

export async function exportRows(portfolios: StoredPortfolio[]): Promise<string[][]> {
  const inputs = portfolios.map((p) => toPortfolioInput(p));
  const { portfolios: valued } = await valueLive(inputs);
  const rows: string[][] = [];
  for (const [i, portfolio] of portfolios.entries()) {
    for (const [j, p] of portfolio.positions.entries()) {
      const pos = inputs[i].positions[j];
      const v = valued[i].positions[j];
      let price: number | null = null;
      let value: number | null = null;
      let profit: number | null = null;
      if (valued[i].isManual && !pos.valueCurrency) {
        // Typed rows are written as typed.
        price = pos.currentPrice;
        value = v.marketValue;
        profit = v.unrealizedPL;
      } else if (!v.unpriced) {
        const toRow = await getRate(v.positionCurrency, v.costCurrency);
        // A broker's own value and profit are in its account currency.
        const broker = valued[i].isManual && pos.valueCurrency ? await getRate(pos.valueCurrency, v.costCurrency) : null;
        if (toRow !== null) {
          price = v.currentPrice * toRow;
          value = broker !== null && pos.marketValue !== null ? pos.marketValue * broker : v.marketValue * toRow;
          profit = broker !== null && pos.unrealizedPnl !== null ? pos.unrealizedPnl * broker : value - v.costBasis;
        }
      }
      const cell = (n: number | null) => (n === null ? "" : String(Math.round(n * 1e6) / 1e6));
      rows.push([
        pos.ticker,
        String(pos.shares),
        String(pos.avgCost),
        cell(price),
        cell(value),
        cell(profit),
        pos.currency,
        p.sector ?? "",
        p.industry ?? "",
        portfolio.name,
      ]);
    }
  }
  return rows;
}
