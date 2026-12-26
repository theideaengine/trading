"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import {
  School,
  CheckCircle,
  RadioButtonUnchecked,
  PlayArrow,
  Route,
} from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { MODULES, ALL_LESSONS, TOTAL_LESSONS, ROUTINE } from "@/lib/learn/curriculum";
import type { LessonProgressDto } from "@/lib/learn/types";

export default function LearnPage() {
  const router = useRouter();
  const [progress, setProgress] = useState<Map<string, LessonProgressDto>>(
    new Map(),
  );
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/learn/progress");
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setProgress(
            new Map(
              (json.data as LessonProgressDto[]).map((p) => [p.lessonSlug, p]),
            ),
          );
        }
      } catch {
        /* progress is decoration — lessons work without it */
      }
      setLoaded(true);
    })();
  }, []);

  const completed = useMemo(
    () =>
      ALL_LESSONS.filter((l) => progress.get(l.slug)?.status === "COMPLETED")
        .length,
    [progress],
  );
  const next = useMemo(
    () =>
      ALL_LESSONS.find((l) => progress.get(l.slug)?.status !== "COMPLETED"),
    [progress],
  );
  const pct = Math.round((completed / TOTAL_LESSONS) * 100);

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <School sx={{ color: themeColors.gold, fontSize: 32 }} />
          <Typography
            variant="h4"
            sx={{
              fontWeight: 600,
              color: "var(--ink)",
              fontFamily: "var(--font-display)",

            }}
          >
            Trading School
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ color: themeColors.textSecondary }}>
          A research-backed course for a returning momentum trader — risk math
          first, then the chart, then the playbook, then the loop that
          compounds. Each lesson ends in a quiz and one concrete drill.
        </Typography>
      </Box>
      {/* Progress band */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 2,
              flexWrap: "wrap",
            }}
          >
            <Box sx={{ flex: "1 1 320px" }}>
              <Typography
                sx={{
                  color: themeColors.textMuted,
                  fontWeight: 600,
                  fontSize: "0.8125rem",
                }}
              >
                Course progress
              </Typography>
              <Typography sx={{ fontWeight: 600, fontSize: "1.4rem" }}>
                {completed} / {TOTAL_LESSONS} lessons
                <Typography
                  component="span"
                  sx={{ color: themeColors.textMuted, ml: 1, fontSize: "0.9rem" }}
                >
                  {pct}%
                </Typography>
              </Typography>
              <LinearProgress
                variant="determinate"
                value={pct}
                sx={{
                  mt: 1,
                  height: 8,
                  borderRadius: 4,
                  bgcolor: "rgba(255, 138, 102,0.12)",
                  "& .MuiLinearProgress-bar": {
                    bgcolor: themeColors.clay,
                    borderRadius: 4,
                  },
                }}
              />
            </Box>
            {loaded && next && (
              <Button
                variant="contained"
                startIcon={<PlayArrow />}
                onClick={() => router.push(`/learn/${next.slug}`)}
                sx={{ fontWeight: 600 }}
              >
                {completed === 0 ? "Start the course" : `Continue: ${next.title}`}
              </Button>
            )}
            {loaded && !next && (
              <Chip
                icon={<CheckCircle />}
                label="Course complete. Re-run a quiz when you forget it."
                sx={{ fontWeight: 600, color: themeColors.success }}
              />
            )}
          </Box>
        </CardContent>
      </Card>
      <Grid container spacing={2}>
        {/* Modules */}
        <Grid size={{ xs: 12, lg: 7 }}>
          {MODULES.map((mod, mi) => {
            const done = mod.lessons.filter(
              (l) => progress.get(l.slug)?.status === "COMPLETED",
            ).length;
            return (
              <Card key={mod.key} sx={{ mb: 2 }}>
                <CardContent>
                  <Box
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: 1,
                    }}
                  >
                    <Typography variant="h6" sx={{ fontWeight: 600 }}>
                      {mi + 1}. {mod.title}
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{ color: themeColors.textMuted, whiteSpace: "nowrap" }}
                    >
                      {done}/{mod.lessons.length}
                    </Typography>
                  </Box>
                  <Typography
                    variant="body2"
                    sx={{ color: themeColors.textSecondary, mb: 1 }}
                  >
                    {mod.tagline}
                  </Typography>
                  <List dense disablePadding>
                    {mod.lessons.map((lesson) => {
                      const p = progress.get(lesson.slug);
                      const isDone = p?.status === "COMPLETED";
                      return (
                        <ListItemButton
                          key={lesson.slug}
                          onClick={() => router.push(`/learn/${lesson.slug}`)}
                          sx={{ borderRadius: 2, py: 0.75 }}
                        >
                          <ListItemIcon sx={{ minWidth: 34 }}>
                            {isDone ? (
                              <CheckCircle
                                sx={{ color: themeColors.success, fontSize: 20 }}
                              />
                            ) : (
                              <RadioButtonUnchecked
                                sx={{ color: themeColors.textMuted, fontSize: 20 }}
                              />
                            )}
                          </ListItemIcon>
                          <ListItemText
                            primary={lesson.title}
                            secondary={lesson.summary}
                            slotProps={{
                              primary: {
                                sx: { fontWeight: 600, fontSize: "0.92rem" },
                              },

                              secondary: {
                                sx: {
                                  fontSize: "0.75rem",
                                  color: themeColors.textMuted,
                                },
                              }
                            }} />
                          <Box sx={{ textAlign: "right", ml: 1, flexShrink: 0 }}>
                            <Typography
                              variant="caption"
                              sx={{ color: themeColors.textMuted, display: "block" }}
                            >
                              {lesson.minutes} min
                            </Typography>
                            {p?.bestScore != null && (
                              <Typography
                                variant="caption"
                                sx={{
                                  color: isDone
                                    ? themeColors.success
                                    : themeColors.warning,
                                  fontWeight: 600,
                                }}
                              >
                                {p.bestScore}%
                              </Typography>
                            )}
                          </Box>
                        </ListItemButton>
                      );
                    })}
                  </List>
                </CardContent>
              </Card>
            );
          })}
        </Grid>

        {/* The Path — standing routine */}
        <Grid size={{ xs: 12, lg: 5 }}>
          <Card>
            <CardContent>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
                <Route sx={{ color: themeColors.sea }} />
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  The Path — your standing routine
                </Typography>
              </Box>
              <Typography
                variant="body2"
                sx={{ color: themeColors.textSecondary, mb: 2 }}
              >
                Lessons teach it once; this loop is where the skill actually
                compounds. Modeled on the SMB report card, the TradeZella
                weekly six-step and Steenbarger&apos;s monthly grading.
              </Typography>
              {ROUTINE.map((step, i) => (
                <Box
                  key={i}
                  sx={{
                    mb: 2,
                    pb: 2,
                    borderBottom:
                      i < ROUTINE.length - 1
                        ? `1px solid ${themeColors.line}`
                        : "none",
                  }}
                >
                  <Typography
                    sx={{
                      color: themeColors.clay,
                      fontWeight: 600,
                      fontSize: "0.8125rem",
                    }}
                  >
                    {step.when}
                  </Typography>
                  <Typography variant="body2" sx={{ my: 0.5 }}>
                    {step.what}
                  </Typography>
                  <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
                    {step.links.map((l) => (
                      <Chip
                        key={l.path + l.label}
                        label={l.label}
                        size="small"
                        onClick={() => router.push(l.path)}
                        sx={{
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          bgcolor: "rgba(108, 201, 218,0.08)",
                          color: themeColors.sea,
                          cursor: "pointer",
                        }}
                      />
                    ))}
                  </Box>
                </Box>
              ))}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </>
  );
}
