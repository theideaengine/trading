"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Typography,
} from "@mui/material";
import {
  ArrowBack,
  ArrowForward,
  CheckCircle,
  FitnessCenter,
  Lightbulb,
} from "@mui/icons-material";
import LessonChart from "@/components/learn/LessonChart";
import Quiz from "@/components/learn/Quiz";
import { themeColors } from "@/lib/theme-constants";
import {
  getLesson,
  getModuleForLesson,
  nextLesson,
} from "@/lib/learn/curriculum";

export default function LessonPage() {
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? "";
  const lesson = getLesson(slug);
  const mod = getModuleForLesson(slug);
  const next = nextLesson(slug);
  const [completed, setCompleted] = useState(false);

  if (!lesson) {
    return (
      <>
        <Alert severity="warning" sx={{ maxWidth: 560 }}>
          Lesson not found.
          <Button size="small" onClick={() => router.push("/learn")} sx={{ ml: 1 }}>
            Back to Trading School
          </Button>
        </Alert>
      </>
    );
  }

  return (
    <>
      <Box sx={{ maxWidth: 860 }}>
        {/* Header */}
        <Button
          startIcon={<ArrowBack />}
          onClick={() => router.push("/learn")}
          size="small"
          sx={{ color: themeColors.textMuted, mb: 1 }}
        >
          Trading School
        </Button>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          {mod && (
            <Chip
              label={mod.title}
              size="small"
              sx={{
                fontWeight: 600,
                fontSize: "0.75rem",
                bgcolor: "rgba(255, 138, 102,0.10)",
                color: themeColors.clay,
              }}
            />
          )}
          <Typography variant="caption" sx={{ color: themeColors.textMuted }}>
            {lesson.minutes} min read · quiz · drill
          </Typography>
        </Box>
        <Typography
          variant="h4"
          sx={{
            fontWeight: 600,
            color: "var(--ink)",
            fontFamily: "var(--font-display)",

            mb: 0.5,
          }}
        >
          {lesson.title}
        </Typography>
        <Typography variant="body1" sx={{ color: themeColors.textSecondary, mb: 3 }}>
          {lesson.summary}
        </Typography>

        {/* Sections */}
        {lesson.sections.map((section, si) => (
          <Box key={si} sx={{ mb: 3 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
              {section.heading}
            </Typography>
            {section.paragraphs.map((p, pi) => (
              <Typography
                key={pi}
                variant="body1"
                sx={{ color: themeColors.textPrimary, mb: 1.25, lineHeight: 1.7 }}
              >
                {p}
              </Typography>
            ))}
            {section.bullets && (
              <Box component="ul" sx={{ pl: 3, my: 1 }}>
                {section.bullets.map((b, bi) => (
                  <Typography
                    component="li"
                    key={bi}
                    variant="body1"
                    sx={{ color: themeColors.textPrimary, mb: 0.75, lineHeight: 1.6 }}
                  >
                    {b}
                  </Typography>
                ))}
              </Box>
            )}
            {section.callout && (
              <Alert
                severity={section.callout.kind === "tip" ? "info" : "warning"}
                icon={section.callout.kind === "tip" ? <Lightbulb /> : undefined}
                sx={{ borderRadius: "12px" }}
              >
                {section.callout.text}
              </Alert>
            )}
          </Box>
        ))}

        {/* Live chart */}
        {lesson.chart && (
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
                See it on a live chart
              </Typography>
              <LessonChart spec={lesson.chart} />
            </CardContent>
          </Card>
        )}

        {/* Takeaways */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
              Takeaways
            </Typography>
            {lesson.takeaways.map((t, ti) => (
              <Box key={ti} sx={{ display: "flex", gap: 1, mb: 0.75 }}>
                <CheckCircle sx={{ color: themeColors.success, fontSize: 18, mt: 0.3 }} />
                <Typography variant="body2" sx={{ lineHeight: 1.6 }}>
                  {t}
                </Typography>
              </Box>
            ))}
          </CardContent>
        </Card>

        {/* Quiz */}
        <Box sx={{ mb: 3 }}>
          <Quiz
            lessonSlug={lesson.slug}
            questions={lesson.quiz}
            onResult={(_score, done) => setCompleted(done)}
          />
        </Box>

        {/* Drill */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
              <FitnessCenter sx={{ color: themeColors.clay, fontSize: 20 }} />
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                The drill
              </Typography>
            </Box>
            <Typography variant="body1" sx={{ lineHeight: 1.7 }}>
              {lesson.drill}
            </Typography>
            {lesson.appLinks && lesson.appLinks.length > 0 && (
              <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mt: 1.5 }}>
                {lesson.appLinks.map((l) => (
                  <Chip
                    key={l.path + l.label}
                    label={l.label}
                    size="small"
                    onClick={() => router.push(l.path)}
                    sx={{
                      fontWeight: 600,
                      fontSize: "0.75rem",
                      bgcolor: "rgba(108, 201, 218,0.08)",
                      color: themeColors.sea,
                      cursor: "pointer",
                    }}
                  />
                ))}
              </Box>
            )}
          </CardContent>
        </Card>

        {/* Footer nav */}
        <Box sx={{ display: "flex", justifyContent: "space-between", mb: 4 }}>
          <Button startIcon={<ArrowBack />} onClick={() => router.push("/learn")}>
            All lessons
          </Button>
          {next && (
            <Button
              variant={completed ? "contained" : "outlined"}
              endIcon={<ArrowForward />}
              onClick={() => router.push(`/learn/${next.slug}`)}
              sx={{ fontWeight: 600 }}
            >
              Next: {next.title}
            </Button>
          )}
        </Box>
      </Box>
    </>
  );
}
