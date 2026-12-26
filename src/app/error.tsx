"use client";

import { useEffect } from "react";
import Link from "next/link";

// Route-segment error boundary. Inline values so it renders without the MUI theme provider.
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The digest is the key into `docker compose logs app` for this failure.
    console.error(error);
  }, [error]);

  return (
    <div style={{ minHeight: "70vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div
        style={{
          background: "var(--panel, #0e2a3f)",
          border: "1px solid var(--line, #1d4462)",
          borderRadius: "var(--card-radius, 16px)",
          padding: "var(--card-pad-y, 20px) var(--card-pad-x, 22px)",
          width: "100%",
          maxWidth: 440,
          textAlign: "center",
          color: "var(--ink, #eef5fa)",
        }}
      >
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>This page could not load</h1>
        <p style={{ fontSize: 14, opacity: 0.75, marginTop: 8 }}>
          Your data is untouched. Try again; the app log has the details.
        </p>
        {error.digest && (
          <p style={{ fontSize: "0.8125rem", opacity: 0.75, marginTop: 12, }}>ref {error.digest}</p>
        )}
        <div style={{ display: "flex", justifyContent: "center", gap: 12, marginTop: 24 }}>
          <button
            type="button"
            onClick={reset}
            style={{ padding: "10px 22px", borderRadius: 9999, border: "none", background: "#ff8a66", color: "#071b2b", fontSize: 14, cursor: "pointer" }}
          >
            Try again
          </button>
          <Link href="/dashboard" style={{ alignSelf: "center", color: "#6cc9da", fontSize: 14 }}>
            Overview
          </Link>
        </div>
      </div>
    </div>
  );
}
