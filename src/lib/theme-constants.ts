/* Colours of the pages. The values live in app/globals.css; plain hex only where MUI or a chart has to calculate with it.
 * The names are historical (gold = the coral accent, navyDark = the page); use the plain ones at the end for new code. */
export const themeColors = {
  gold: "#ff8a66",
  goldLight: "#ffb199",
  goldDark: "#ff8a66",
  navyDark: "var(--page)",
  navyMid: "var(--raised)",
  navyLight: "var(--panel)",
  cardBg: "var(--panel)",
  accentBlue: "#6cc9da",
  sage: "#8fcbb4",
  accentCyan: "#6cc9da",
  textPrimary: "var(--ink)",
  textSecondary: "var(--ink-soft)",
  textMuted: "var(--ink-muted)",
  success: "var(--success)",
  warning: "var(--warning)",
  warningText: "var(--warning-text)",
  clayText: "#ff8a66",
  error: "var(--error)",
  clay: "#ff8a66",
  clayDeep: "#ff8a66",
  clayLight: "#ffb199",
  olive: "#8fcbb4",
  oliveLight: "#b4dccd",
  sea: "#6cc9da",
  seaDeep: "#3aa0b5",
  warmGold: "#f2c46b",
  cream: "var(--page)",
  sand: "var(--raised)",
  paper: "var(--panel)",
  ink: "var(--ink)",
  line: "var(--line)",
} as const;

export type ThemeColors = typeof themeColors;

/* Sign-in and first start: a navy panel on the same picture. */
export const authPalette = {
  clay: "#ff8a66",
  clayDeep: "#ff8a66",
  ink: "#eef5fa",
  muted: "#bccddb",
  line: "rgba(180, 214, 240, 0.35)",
  cream: "transparent",
  sea: "#6cc9da",
} as const;

export const fontVars = { display: "var(--font-display)", body: "var(--font-body)" } as const;
