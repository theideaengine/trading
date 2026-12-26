/* Learning-layer content types. Lessons are static TypeScript content (no DB,
 * no CMS) rendered by /learn — only per-user PROGRESS lives in Postgres. */

export type OverlayKind =
  | "sma20"
  | "sma50"
  | "sma200"
  | "ema9"
  | "ema20"
  | "bollinger20";

export type PaneKind = "rsi" | "macd";

/** A real, live chart that illustrates the lesson concept on current data. */
export interface LessonChartSpec {
  ticker: string;
  period: "3mo" | "6mo" | "1y" | "2y" | "5y";
  overlays?: OverlayKind[];
  pane?: PaneKind;
  caption: string;
}

export interface LessonCallout {
  kind: "tip" | "warning";
  text: string;
}

export interface LessonSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  callout?: LessonCallout;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  /** Index into options. */
  answer: number;
  explain: string;
}

/** Link from a lesson to the app page where the concept is practiced. */
export interface AppLink {
  label: string;
  path: string;
}

export interface Lesson {
  slug: string;
  title: string;
  summary: string;
  minutes: number;
  sections: LessonSection[];
  chart?: LessonChartSpec;
  takeaways: string[];
  quiz: QuizQuestion[];
  appLinks?: AppLink[];
  /** One concrete thing to do in the app/market after the lesson. */
  drill: string;
}

export interface LearnModule {
  key: string;
  title: string;
  tagline: string;
  lessons: Lesson[];
}

export interface LessonProgressDto {
  lessonSlug: string;
  status: "IN_PROGRESS" | "COMPLETED";
  bestScore: number | null;
  attempts: number;
  completedAt: string | null;
}

/** Quiz pass threshold (percent) for marking a lesson complete. */
export const PASS_SCORE = 70;
