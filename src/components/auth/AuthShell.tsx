import type { ReactNode } from "react";
import { Box, Typography } from "@mui/material";
import { TrendingUp } from "@mui/icons-material";
import { authPalette } from "@/lib/theme-constants";

const { clay: CLAY, ink: INK, muted: MUTED, line: LINE } = authPalette;

/** One flat navy panel over the coast picture, shared by the login and the first-run setup. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        background:
          "linear-gradient(90deg, rgba(5,18,32,.75), rgba(5,18,32,.35)), #0a2236 url(/harbour.webp) 50% 70% / cover no-repeat",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 2,
      }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: 440,
          background: "#143650",
          border: `1px solid ${LINE}`,
          borderRadius: "var(--card-radius)",
          p: "var(--card-pad-y) var(--card-pad-x)",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, mb: 3 }}>
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: "12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: CLAY,
            }}
          >
            <TrendingUp sx={{ color: "#071b2b", fontSize: 24 }} />
          </Box>
          <Box>
            <Typography sx={{ fontSize: "1.25rem", fontWeight: 600, color: INK, lineHeight: 1.2 }}>
              Trading <Box component="span" sx={{ color: CLAY }}>desk</Box>
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: MUTED }}>by The Idea Engine</Typography>
          </Box>
        </Box>
        {children}
      </Box>
    </Box>
  );
}
