"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import { Box, Link, Typography } from "@mui/material";
import { themeColors } from "@/lib/theme-constants";
import { safeLinkHref } from "@/lib/safeUrl";

// Renders assistant markdown (sentiment reports, AI analysis) with the Gold/Navy
// theme. Links open in a new tab so cited sources are clickable.
const components: Components = {
  h1: ({ children }) => (
    <Typography
      variant="h6"
      sx={{ fontWeight: 600, color: themeColors.gold, mt: 2, mb: 1 }}
    >
      {children}
    </Typography>
  ),
  h2: ({ children }) => (
    <Typography
      variant="subtitle1"
      sx={{ fontWeight: 600, color: themeColors.gold, mt: 2, mb: 0.5 }}
    >
      {children}
    </Typography>
  ),
  h3: ({ children }) => (
    <Typography variant="subtitle2" sx={{ fontWeight: 600, mt: 1.5, mb: 0.5 }}>
      {children}
    </Typography>
  ),
  p: ({ children }) => (
    <Typography variant="body2" sx={{ mb: 1, lineHeight: 1.7 }}>
      {children}
    </Typography>
  ),
  ul: ({ children }) => (
    <Box component="ul" sx={{ pl: 3, my: 1 }}>
      {children}
    </Box>
  ),
  ol: ({ children }) => (
    <Box component="ol" sx={{ pl: 3, my: 1 }}>
      {children}
    </Box>
  ),
  li: ({ children }) => (
    <Typography component="li" variant="body2" sx={{ mb: 0.5, lineHeight: 1.7 }}>
      {children}
    </Typography>
  ),
  a: ({ href, children }) => (
    <Link
      href={safeLinkHref(href)}
      target="_blank"
      rel="noopener noreferrer"
      sx={{ color: themeColors.gold, fontWeight: 500 }}
    >
      {children}
    </Link>
  ),
  strong: ({ children }) => (
    <Box component="strong" sx={{ fontWeight: 600 }}>
      {children}
    </Box>
  ),
  em: ({ children }) => (
    <Box component="em" sx={{ fontStyle: "italic" }}>
      {children}
    </Box>
  ),
  hr: () => (
    <Box
      component="hr"
      sx={{ border: 0, borderTop: "1px solid rgba(255, 138, 102, 0.2)", my: 1.5 }}
    />
  ),
  code: ({ children }) => (
    <Box
      component="code"
      sx={{
        px: 0.5,
        py: 0.1,
        borderRadius: 0.5,
        bgcolor: "rgba(180, 214, 240, 0.06)",
        fontSize: "0.9em",
      }}
    >
      {children}
    </Box>
  ),
};

export default function MarkdownMessage({ content }: { content: string }) {
  return (
    <Box
      sx={{
        wordBreak: "break-word",
        "& > :first-of-type": { mt: 0 },
        "& > :last-child": { mb: 0 },
      }}
    >
      <ReactMarkdown components={components}>{content}</ReactMarkdown>
    </Box>
  );
}
