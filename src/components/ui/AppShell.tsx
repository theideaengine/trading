"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import AlertNotifier from "./AlertNotifier";
import CommandPalette from "./CommandPalette";
import GlobalTicker from "./GlobalTicker";
import Sidebar from "./Sidebar";

export default function AppShell({ children, demo = false }: { children: React.ReactNode; demo?: boolean }) {
  const pathname = usePathname();
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <Sidebar />
      <CommandPalette />
      <AlertNotifier />
      <main id="main" className="shell-main">
        {/* The demo says what it is and how to leave it; the setup page deletes the demo when you go on. */}
        {demo && (
          <p className="demo-bar" data-testid="demo-bar">
            You are looking at demo data. <Link href="/setup?own=1">Start with my own account</Link>
          </p>
        )}
        {/* The overview shows the positions on the picture instead. */}
        {pathname !== "/dashboard" && <GlobalTicker />}
        {children}
      </main>
    </div>
  );
}
