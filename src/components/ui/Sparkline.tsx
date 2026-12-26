"use client";

import { useId } from "react";

/* Lightweight inline SVG sparkline — area fill + line, direction-coloured.
 * No charting dependency, stretches to its container width, reserves vertical
 * space to avoid layout shift. Decorative: hidden from the a11y tree (the
 * adjacent price + % carry the meaning). */
interface SparklineProps {
  points: number[];
  color: string;
  height?: number;
}

export default function Sparkline({ points, color, height = 32 }: SparklineProps) {
  const W = 120; // viewBox width; svg stretches to 100% via preserveAspectRatio
  // Stable per-instance gradient id. Never derive it from the colour string:
  // `var(--error)` yields an invalid id, `url(#…)` fails and the area paints black.
  const gid = `spark-${useId().replace(/:/g, "")}`;

  // Reserve the same height when there is nothing to draw (prevents CLS).
  if (!points || points.length < 2) {
    return <svg width="100%" height={height} aria-hidden="true" />;
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const step = W / (points.length - 1);
  const pad = 2;

  const coords = points.map((p, i) => {
    const x = i * step;
    const y = height - pad - ((p - min) / range) * (height - pad * 2);
    return [x, y] as const;
  });

  const line = coords
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const area = `${line} L${W},${height} L0,${height} Z`;

  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${W} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.2} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} stroke="none" />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
