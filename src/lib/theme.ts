"use client";

import { createTheme, alpha } from "@mui/material/styles";
import { themeColors } from "./theme-constants";

const DISPLAY = "var(--font-display), system-ui, -apple-system, sans-serif";
const BODY = "var(--font-body), system-ui, -apple-system, sans-serif";
const NUM = BODY;

/** MUI theme with the values of globals.css as plain hex, because MUI calculates with them. */
export function createTradingTheme() {

  const bgDefault = "#071b2b";
  const bgPaper = "#0e2a3f";
  const textPrimary = "#eef5fa";
  const textSecondary = "#bccddb";
  const line = "rgba(180, 214, 240, 0.17)";
  const accent = themeColors.clay;
  const onAccent = "#071b2b";

  return createTheme({
    palette: {
      mode: "dark",
      primary: {
        main: accent,
        light: themeColors.clayLight,
        dark: themeColors.clayDeep,
        contrastText: onAccent,
      },
      secondary: {
        main: themeColors.olive,
        light: themeColors.oliveLight,
        dark: "#5fa88e",
        contrastText: "#071b2b",
      },
      info: { main: themeColors.sea },
      background: { default: bgDefault, paper: bgPaper },
      text: { primary: textPrimary, secondary: textSecondary, disabled: "#9db1c2" },
      action: { disabled: "#9db1c2", disabledBackground: "rgba(180, 214, 240, 0.12)" },
      success: { main: "#6ee0c4" },
      warning: { main: "#f2c46b" },
      error: { main: "#ff8593" },
      divider: line,
    },
    typography: {
      fontFamily: BODY,
      // Tabular figures everywhere — prices/volumes/ratios stay column-aligned.
      h1: { fontFamily: DISPLAY, fontSize: "2.9rem", fontWeight: 600, lineHeight: 1.08, letterSpacing: "-0.02em" },
      h2: { fontFamily: DISPLAY, fontSize: "2.25rem", fontWeight: 600, lineHeight: 1.15, letterSpacing: "-0.015em" },
      h3: { fontFamily: DISPLAY, fontSize: "1.75rem", fontWeight: 600, lineHeight: 1.2, letterSpacing: "-0.01em" },
      h4: { fontFamily: NUM, fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.25 },
      h5: { fontFamily: NUM, fontSize: "1.2rem", fontWeight: 600, lineHeight: 1.3 },
      // h6 is the title of a card: the same size as the title of an overview tile (--card-title in globals.css).
      h6: { fontFamily: DISPLAY, fontSize: "var(--card-title)", fontWeight: 600, lineHeight: 1.35 },
      body1: { fontSize: "1rem", lineHeight: 1.6 },
      body2: { fontSize: "0.875rem", lineHeight: 1.55 },
      button: { fontSize: "0.9rem", fontWeight: 600, letterSpacing: "0.01em", textTransform: "none" as const },
    },
    shape: { borderRadius: 14 },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            backgroundColor: bgDefault,
            backgroundImage: "none",
            minHeight: "100vh",
            // tabular figures app-wide — the right default for a data product
            fontVariantNumeric: "tabular-nums",
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: { borderRadius: 9, padding: "9px 18px", transition: "background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease", "&:active": { transform: "scale(0.98)" } },
          contained: {
            backgroundColor: accent,
            backgroundImage: "none",
            color: onAccent,
            boxShadow: "none",
            border: "1px solid transparent",
            "&:hover": {
              backgroundColor: themeColors.clayLight,
              filter: "brightness(1.06)",
              boxShadow: "none",
            },
            "&:active": { transform: "translateY(0)", filter: "brightness(0.97)" },
          },
          outlined: {
            borderColor: alpha(accent, 0.5),
            color: accent,
            "&:hover": { borderColor: accent, backgroundColor: alpha(accent, 0.07) },
          },
          text: { color: accent, "&:hover": { backgroundColor: alpha(accent, 0.07) } },
        },
      },
      MuiSwitch: {
        styleOverrides: {
          thumb: { boxShadow: "none" },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            backgroundColor: bgPaper,
            backgroundImage: "none",
            border: `1px solid ${line}`,
            borderRadius: "var(--card-radius)",
            boxShadow: "none",
            // A card alone in its grid cell fills the cell, so a row of cards is as tall as its tallest; cards
            // stacked in one cell keep their own height.
            ".MuiGrid-root > &:only-child": { height: "100%" },
          },
        },
      },
      MuiCardContent: {
        styleOverrides: {
          root: {
            padding: "var(--card-pad-y) var(--card-pad-x)",
            "&:last-child": { paddingBottom: "var(--card-pad-y)" },
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: "none", backgroundColor: bgPaper },
          outlined: { border: `1px solid ${line}` },
        },
      },
      MuiAppBar: {
        styleOverrides: {
          root: { backgroundColor: bgPaper, backgroundImage: "none", color: textPrimary, boxShadow: "none", borderBottom: `1px solid ${line}` },
        },
      },
      MuiDrawer: {
        styleOverrides: { paper: { backgroundColor: bgPaper, backgroundImage: "none", borderRight: `1px solid ${line}` } },
      },
      MuiTableCell: {
        styleOverrides: {
          root: { borderBottom: `1px solid ${line}`, fontVariantNumeric: "tabular-nums" },
          head: { fontWeight: 600, color: textSecondary, backgroundColor: "transparent" },
        },
      },
      MuiTextField: {
        styleOverrides: {
          root: {
            "& .MuiOutlinedInput-root": {
              borderRadius: 12,
              backgroundColor: "rgba(255,255,255,0.04)",
              "& fieldset": { borderColor: line },
              "&:hover fieldset": { borderColor: themeColors.clayLight },
              "&.Mui-focused fieldset": { borderColor: accent },
            },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 999, fontWeight: 600 },
          outlined: { borderColor: line },
        },
      },
      MuiDivider: { styleOverrides: { root: { borderColor: line } } },
      MuiLinearProgress: {
        styleOverrides: {
          root: { backgroundColor: "rgba(255,255,255,0.08)" },
          bar: { backgroundColor: accent },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: { backgroundColor: "#1d4462", color: "#eef5fa", fontSize: "0.78rem", borderRadius: 8 },
          arrow: { color: "#1d4462" },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: "none",
            borderColor: line,
            color: textSecondary,
            "&.Mui-selected": {
              color: accent,
              backgroundColor: alpha(accent, 0.1),
              "&:hover": { backgroundColor: alpha(accent, 0.16) },
            },
          },
        },
      },
    },
  });
}

export const tradingTheme = createTradingTheme();

export default tradingTheme;
