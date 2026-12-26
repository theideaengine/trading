"use client";

import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { tradingTheme } from "./theme";

export function ThemeWrapper({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider theme={tradingTheme}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}
