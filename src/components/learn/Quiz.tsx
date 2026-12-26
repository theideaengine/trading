"use client";

import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControlLabel,
  Radio,
  RadioGroup,
  Typography,
} from "@mui/material";
import { CheckCircle, Cancel, Replay } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { PASS_SCORE, type QuizQuestion } from "@/lib/learn/types";

interface QuizProps {
  lessonSlug: string;
  questions: QuizQuestion[];
  /** Called after the server accepted the result, with the new status. */
  onResult?: (score: number, completed: boolean) => void;
}

export default function Quiz({ lessonSlug, questions, onResult }: QuizProps) {
  const [answers, setAnswers] = useState<(number | null)[]>(
    questions.map(() => null),
  );
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const allAnswered = answers.every((a) => a !== null);
  const passed = score >= PASS_SCORE;

  const submit = async () => {
    const correct = questions.filter((q, i) => answers[i] === q.answer).length;
    const pct = Math.round((correct / questions.length) * 100);
    setScore(pct);
    setSubmitted(true);
    setSaving(true);
    setSaveError(false);
    try {
      const res = await fetch("/api/learn/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonSlug, score: pct }),
      });
      const json = await res.json();
      if (!json.success) throw new Error();
      onResult?.(pct, pct >= PASS_SCORE);
    } catch {
      setSaveError(true);
    }
    setSaving(false);
  };

  const reset = () => {
    setAnswers(questions.map(() => null));
    setSubmitted(false);
    setScore(0);
    setSaveError(false);
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.5 }}>
          Check yourself
        </Typography>
        <Typography variant="body2" sx={{ color: themeColors.textMuted, mb: 2 }}>
          {questions.length} questions · score {PASS_SCORE}%+ to mark the lesson
          complete. Wrong answers show the why — that&apos;s the point.
        </Typography>

        {questions.map((q, qi) => {
          const chosen = answers[qi];
          const isCorrect = submitted && chosen === q.answer;
          const isWrong = submitted && chosen !== null && chosen !== q.answer;
          return (
            <Box key={qi} sx={{ mb: 2.5 }}>
              <Typography sx={{ fontWeight: 600, mb: 0.5 }}>
                {qi + 1}. {q.q}
              </Typography>
              <RadioGroup
                value={chosen ?? ""}
                onChange={(_, v) => {
                  if (submitted) return;
                  setAnswers((prev) =>
                    prev.map((a, i) => (i === qi ? Number(v) : a)),
                  );
                }}
              >
                {q.options.map((opt, oi) => (
                  <FormControlLabel
                    key={oi}
                    value={oi}
                    control={<Radio size="small" />}
                    disabled={submitted}
                    label={
                      <Typography
                        variant="body2"
                        sx={{
                          color:
                            submitted && oi === q.answer
                              ? themeColors.success
                              : submitted && oi === chosen
                                ? themeColors.error
                                : themeColors.textSecondary,
                          fontWeight: submitted && oi === q.answer ? 700 : 400,
                        }}
                      >
                        {opt}
                      </Typography>
                    }
                  />
                ))}
              </RadioGroup>
              {isCorrect && (
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.success, display: "flex", gap: 0.5, alignItems: "center" }}
                >
                  <CheckCircle sx={{ fontSize: 16 }} /> {q.explain}
                </Typography>
              )}
              {isWrong && (
                <Typography
                  variant="body2"
                  sx={{ color: themeColors.error, display: "flex", gap: 0.5, alignItems: "center" }}
                >
                  <Cancel sx={{ fontSize: 16 }} /> {q.explain}
                </Typography>
              )}
            </Box>
          );
        })}

        {!submitted ? (
          <Button
            variant="contained"
            disabled={!allAnswered || saving}
            onClick={submit}
            sx={{ fontWeight: 600 }}
          >
            Check answers
          </Button>
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
            <Alert
              severity={passed ? "success" : "warning"}
              sx={{ flex: "1 1 280px" }}
            >
              {passed
                ? `${score}% — lesson complete. On to the drill below.`
                : `${score}% — re-read the sections you missed and retake (need ${PASS_SCORE}%).`}
              {saveError && " (Progress could not be saved — retake to retry.)"}
            </Alert>
            {!passed && (
              <Button startIcon={<Replay />} onClick={reset} sx={{ fontWeight: 600 }}>
                Retake
              </Button>
            )}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
