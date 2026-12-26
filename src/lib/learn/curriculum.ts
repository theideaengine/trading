import type { LearnModule, Lesson } from "./types";
import { frameModule } from "./content/frame";
import { chartModule } from "./content/chart";
import { playbookModule } from "./content/playbook";
import { loopModule } from "./content/loop";

/* The course, in recommended order. Research-backed structure: risk math + probabilistic frame FIRST (Douglas/Tharp),
 * then the chart-reading refresher (Grimes), then the named-setup playbook
 * (Bellafiore/SMB), then the review loop (Steenbarger) as the capstone. */
export const MODULES: LearnModule[] = [
  frameModule,
  chartModule,
  playbookModule,
  loopModule,
];

export const ALL_LESSONS: Lesson[] = MODULES.flatMap((m) => m.lessons);

const bySlug = new Map(ALL_LESSONS.map((l) => [l.slug, l]));

export function getLesson(slug: string): Lesson | undefined {
  return bySlug.get(slug);
}

export function getModuleForLesson(slug: string): LearnModule | undefined {
  return MODULES.find((m) => m.lessons.some((l) => l.slug === slug));
}

/** The lesson after `slug` in course order, or undefined at the end. */
export function nextLesson(slug: string): Lesson | undefined {
  const i = ALL_LESSONS.findIndex((l) => l.slug === slug);
  return i >= 0 ? ALL_LESSONS[i + 1] : undefined;
}

export const TOTAL_LESSONS = ALL_LESSONS.length;

/* ── The Path — the standing routine that ties lessons to live trading. ──
 * Source: SMB daily report card, TradeZella weekly 6-step, Steenbarger
 * monthly grading. Rendered on the /learn hub. */

export interface RoutineStep {
  when: string;
  what: string;
  links: { label: string; path: string }[];
}

export const ROUTINE: RoutineStep[] = [
  {
    when: "Pre-market · 10 min",
    what: "Regime + AI brief, Scanner/In-Play candidates — then rate your mood 1-5 and set today's risk budget before you open the watchlist.",
    links: [
      { label: "Market", path: "/market" },
      { label: "Scanner", path: "/scanner" },
      { label: "In Play", path: "/in-play" },
    ],
  },
  {
    when: "Before any entry",
    what: "Playbook check (is it a named play?), then the if-then in Trade Plan: trigger, stop at premise-failure, size at 1% from Risk Calc, 2R+ to target.",
    links: [
      { label: "Trade Plan", path: "/plan" },
      { label: "Risk Calc", path: "/risk" },
      { label: "Setups", path: "/setups" },
    ],
  },
  {
    when: "Post-market · 5–10 min",
    what: "Journal the day: mistake tags (winners too), a process grade per trade, one report-card line on this month's goal.",
    links: [{ label: "Journal", path: "/journal" }],
  },
  {
    when: "Weekly · 30 min, fixed slot",
    what: "The six steps: narrative → metrics vs baseline → sort by rule-adherence → find the pattern break → 3 observations → ONE rule change. Coach-review the week's closed trades.",
    links: [
      { label: "Journal", path: "/journal" },
      { label: "Performance", path: "/performance" },
    ],
  },
  {
    when: "Weekly skill block · 2×30 min",
    what: "One course lesson + its drill, market closed. Re-run any lesson quiz that's gone soft.",
    links: [{ label: "Learn", path: "/learn" }],
  },
  {
    when: "Monthly · 45 min",
    what: "Cost-per-tag refresh → worst tag becomes next month's goal. Per-play expectancy: PF <1.2 over 20+ trades demotes to sim-only.",
    links: [
      { label: "Journal", path: "/journal" },
      { label: "Backtest", path: "/backtest" },
    ],
  },
];
