import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["yahoo-finance2"],
  images: {
    formats: ["image/avif", "image/webp"],
  },

  typescript: {
    ignoreBuildErrors: false,
  },

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-XSS-Protection", value: "0" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: 'camera=(), microphone=(), geolocation=(), unload=*',
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000",
          },
          // Content-Security-Policy is set in src/proxy.ts (it allow-lists TradingView).
        ],
      },
    ];
  },

  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
    // The proxy buffers request bodies up to this size (default 10 MB, larger = truncated).
    // Broker PDF import accepts ≤ 10 MB raw; journal screenshots ≤ 2 MB.
    proxyClientMaxBodySize: "11mb",
    optimizePackageImports: [
      "@mui/icons-material",
      "@mui/material",
      "recharts",
      "lightweight-charts",
    ],
  },

  env: {
    NEXT_PUBLIC_APP_NAME: "Trading desk",
    NEXT_PUBLIC_APP_VERSION: pkg.version,
  },
};

export default nextConfig;
