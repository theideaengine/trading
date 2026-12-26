"use client";

import { useState, useEffect } from "react";
import {
  Box,
  Typography,
  List,
  ListItem,
  ListItemText,
  ListItemAvatar,
  Avatar,
  Link,
  CircularProgress,
  Card,
  CardContent,
} from "@mui/material";
import { Article } from "@mui/icons-material";
import { themeColors } from "@/lib/theme-constants";
import { safeLinkHref } from "@/lib/safeUrl";

interface NewsItem {
  title: string;
  link: string;
  publisher: string;
  publishedAt: string;
  thumbnail: string | null;
}

function formatRelativeTime(isoDate: string): string {
  const now = Date.now();
  const then = new Date(isoDate).getTime();
  const diffSeconds = Math.floor((now - then) / 1000);

  if (diffSeconds < 60) return "just now";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths}mo ago`;
}

interface NewsFeedProps {
  ticker: string;
  compact?: boolean;
}

export default function NewsFeed({ ticker, compact = false }: NewsFeedProps) {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchNews() {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/news?ticker=${encodeURIComponent(ticker)}`,
        );
        const json = await res.json();
        if (json.success) {
          setNews(json.data);
        }
      } catch {
        /* silent */
      }
      setLoading(false);
    }
    fetchNews();
  }, [ticker]);

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
        <CircularProgress size={28} sx={{ color: themeColors.gold }} />
      </Box>
    );
  }

  const items = compact ? news.slice(0, 3) : news;

  if (items.length === 0) {
    return (
      <Box sx={{ textAlign: "center", py: 4 }}>
        <Typography sx={{ color: themeColors.textMuted }}>
          No news available
        </Typography>
      </Box>
    );
  }

  if (compact) {
    return (
      <List dense disablePadding>
        {items.map((item, i) => (
          <ListItem key={i} disableGutters sx={{ py: 0.5 }}>
            <ListItemText
              primary={
                <Link
                  href={safeLinkHref(item.link)}
                  target="_blank"
                  rel="noopener noreferrer"
                  underline="hover"
                  sx={{
                    color: themeColors.textPrimary,
                    fontSize: "0.85rem",
                    fontWeight: 500,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {item.title}
                </Link>
              }
              secondary={
                <Typography
                  variant="caption"
                  sx={{ color: themeColors.textMuted }}
                >
                  {item.publisher} &middot;{" "}
                  {formatRelativeTime(item.publishedAt)}
                </Typography>
              }
            />
          </ListItem>
        ))}
      </List>
    );
  }

  return (
    <List disablePadding>
      {items.map((item, i) => (
        <Card
          key={i}
          sx={{
            mb: 1.5,
          }}
        >
          <CardContent>
            <ListItem disableGutters disablePadding>
              <ListItemAvatar sx={{ minWidth: 76 }}>
                <Avatar
                  variant="rounded"
                  src={item.thumbnail || undefined}
                  sx={{
                    width: 64,
                    height: 64,
                    bgcolor: "rgba(255, 138, 102, 0.1)",
                  }}
                >
                  <Article sx={{ color: themeColors.gold }} />
                </Avatar>
              </ListItemAvatar>
              <ListItemText
                primary={
                  <Link
                    href={safeLinkHref(item.link)}
                    target="_blank"
                    rel="noopener noreferrer"
                    underline="hover"
                    sx={{
                      color: themeColors.textPrimary,
                      fontWeight: 600,
                      fontSize: "0.95rem",
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {item.title}
                  </Link>
                }
                secondary={
                  <Typography
                    variant="caption"
                    sx={{ color: themeColors.textMuted }}
                  >
                    {item.publisher} &middot;{" "}
                    {formatRelativeTime(item.publishedAt)}
                  </Typography>
                }
              />
            </ListItem>
          </CardContent>
        </Card>
      ))}
    </List>
  );
}
