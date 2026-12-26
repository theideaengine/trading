import type { Metadata } from "next";
import { headers } from "next/headers";
import AppShell from "@/components/ui/AppShell";
import { BaseCurrencyProvider } from "@/components/ui/BaseCurrency";
import { getSession } from "@/lib/auth";
import { DEFAULT_BASE_CURRENCY } from "@/lib/currencies";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { titleFor } from "@/lib/nav";

/** Each page gets its menu name as the tab title. The proxy passes the request path in `x-request-path`. */
export async function generateMetadata(): Promise<Metadata> {
  const path = (await headers()).get("x-request-path") ?? "";
  return { title: { absolute: titleFor(path) } };
}

/** Menu, search, alert notifier and ticker stay mounted while you move between pages. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const currency = session ? await getBaseCurrency(session.userId) : DEFAULT_BASE_CURRENCY;
  return (
    <BaseCurrencyProvider currency={currency}>
      <AppShell demo={session?.user.role === "DEMO"}>{children}</AppShell>
    </BaseCurrencyProvider>
  );
}
