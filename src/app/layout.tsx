import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import { ThemeWrapper } from "@/lib/ThemeContext";
import { NonceProvider } from "@/lib/NonceContext";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    template: "%s | Trading desk",
    default: "Trading desk by The Idea Engine",
  },
  description:
    "Stock research and portfolio tracking that runs on your own computer.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#071b2b",
};

// Reading the request headers makes EVERY route render per request (no static
// prerender), which is what lets each authenticated page carry the proxy's per-request
// CSP nonce — a prerendered page's inline bootstrap scripts could not match it.
// Next stamps the nonce on its own scripts itself (from the request's CSP header);
// the provider passes it to client code that injects scripts (TradingViewChart).
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en"
      suppressHydrationWarning
    >
      <body>
        <AppRouterCacheProvider>
          <NonceProvider nonce={nonce}>
            <ThemeWrapper>{children}</ThemeWrapper>
          </NonceProvider>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
