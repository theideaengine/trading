"use client";

import { Chip, Tooltip } from "@mui/material";
import { EventBusy } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import type { UpcomingEarning } from "@/lib/useUpcomingEarnings";

/** "ER in Nd" badge — warns that a held/watched name reports earnings soon, so
 * you don't unknowingly hold a swing through the print. Shown only within the
 * window (default 21 days); red if imminent (<= 7d). */
export default function EarningsBadge({
  earning,
  withinDays = 21,
}: {
  earning: UpcomingEarning | undefined;
  withinDays?: number;
}) {
  if (!earning || earning.days > withinDays) return null;
  const imminent = earning.days <= 7;
  const label = earning.days === 0 ? "ER today" : `ER ${earning.days}d`;
  return (
    <Tooltip title={`Reports earnings ${earning.date} (in ${earning.days} day${earning.days === 1 ? "" : "s"})`}>
      <Chip
        icon={<EventBusy sx={{ fontSize: "13px !important" }} />}
        label={label}
        size="small"
        sx={{
          height: 20,
          fontSize: "0.75rem",
          fontWeight: 600,
          backgroundColor: imminent ? "rgba(255, 133, 147,0.16)" : "rgba(242, 196, 107,0.16)",
          // text tokens flip per theme (light #ff8593 / #f2c46b, dark #ff8593 / #f2c46b)
          color: imminent ? themeColors.error : themeColors.warningText,
          "& .MuiChip-icon": { color: "inherit" },
        }}
      />
    </Tooltip>
  );
}
