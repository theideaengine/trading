import { after } from "next/server";
import { getSession } from "@/lib/auth";
import { refreshOnOpen } from "@/lib/services/dailyRefresh";

/**
 * Server wrapper around the (client) dashboard: once the response is sent, `after()` starts
 * the day's refresh when the user has no snapshot for today (broker sync, FX, snapshot,
 * alerts — `lib/services/dailyRefresh.ts`). Nothing needs a scheduler;
 * never blocks the render, never throws.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session) {
    const { userId } = session;
    after(() => refreshOnOpen(userId));
  }
  return children;
}
