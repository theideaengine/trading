"use client";

// =============================================================================
// Dynamic Chart Components - Lazy-loaded Recharts wrappers
// =============================================================================
// These components use next/dynamic to lazy-load Recharts, reducing initial bundle size
// by ~300KB. Charts are only loaded when they're actually rendered.
// =============================================================================

import dynamic from "next/dynamic";
import { Box, CircularProgress } from "@mui/material";
import { themeColors } from "@/lib/theme-constants";
import type { ComponentType } from "react";

// Loading fallback for charts
function ChartLoading() {
  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 200,
        color: themeColors.gold,
      }}
    >
      <CircularProgress color="inherit" size={40} />
    </Box>
  );
}

// Dynamically imported chart components
// Using type assertions via unknown to fix next/dynamic + recharts type incompatibilities
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = ComponentType<any>;

export const DynamicPieChart = dynamic(
  () =>
    import("recharts").then((mod) => mod.PieChart as unknown as AnyComponent),
  { ssr: false, loading: ChartLoading },
);

export const DynamicPie = dynamic(
  () => import("recharts").then((mod) => mod.Pie as unknown as AnyComponent),
  { ssr: false },
);

// NOTE: no DynamicCell on purpose. Recharts identifies <Cell> children by
// component type; a next/dynamic wrapper is not recognised, so every slice
// falls back to the default grey fill. Import `Cell` straight from "recharts"
// (it is a tiny element, the chart itself stays lazy).

export const DynamicResponsiveContainer = dynamic(
  () =>
    import("recharts").then(
      (mod) => mod.ResponsiveContainer as unknown as AnyComponent,
    ),
  { ssr: false },
);

export const DynamicTooltip = dynamic(
  () =>
    import("recharts").then((mod) => mod.Tooltip as unknown as AnyComponent),
  { ssr: false },
);

// Re-export loading component for custom use
export { ChartLoading };
