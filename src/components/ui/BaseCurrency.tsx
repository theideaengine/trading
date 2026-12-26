"use client";

import { createContext, useContext, useMemo } from "react";
import { asBaseCurrency, DEFAULT_BASE_CURRENCY, type BaseCurrency } from "@/lib/currencies";
import { currencySign, money as formatMoney, moneyK as formatMoneyK } from "@/lib/services/risk/format";

const Ctx = createContext<BaseCurrency>(DEFAULT_BASE_CURRENCY);

/** Gives every page the signed-in user's base currency; the layout reads it on the server. */
export function BaseCurrencyProvider({ currency, children }: { currency: string; children: React.ReactNode }) {
  return <Ctx.Provider value={asBaseCurrency(currency)}>{children}</Ctx.Provider>;
}

export function useBaseCurrency(): BaseCurrency {
  return useContext(Ctx);
}

/** Amount formatters bound to the base currency. */
export function useMoney() {
  const currency = useBaseCurrency();
  return useMemo(
    () => ({
      currency,
      /** "€", "$" or "£". */
      sign: currencySign(currency),
      /** €12,345 (no decimals). */
      money: (n: number | null | undefined, plus = false) => formatMoney(n, currency, plus),
      /** €12.3k. */
      moneyK: (n: number | null | undefined, plus = false) => formatMoneyK(n, currency, plus),
    }),
    [currency],
  );
}
