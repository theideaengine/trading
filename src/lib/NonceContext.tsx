"use client";

import { createContext, useContext } from "react";

// Per-request CSP nonce (src/proxy.ts → `x-nonce` → root layout). Client code that
// injects a <script> (TradingViewChart) stamps it so the script is allowed by the
// nonce + 'strict-dynamic' policy. Undefined on public pages (they run 'unsafe-inline').
const NonceContext = createContext<string | undefined>(undefined);

export function NonceProvider({
  nonce,
  children,
}: {
  nonce: string | undefined;
  children: React.ReactNode;
}) {
  return <NonceContext.Provider value={nonce}>{children}</NonceContext.Provider>;
}

export const useNonce = () => useContext(NonceContext);
