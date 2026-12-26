"use client";

// Replaces the root layout when the layout itself throws, so it cannot rely on the
// MUI theme or globals.css — literal values, inline.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#071b2b",
          color: "#eef5fa",
          fontFamily: 'Outfit, system-ui, sans-serif',
        }}
      >
        <div
          style={{
            background: "#0e2a3f",
            border: "1px solid #1d4462",
            borderRadius: 16,
            padding: "20px 22px",
            maxWidth: 420,
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 22, margin: 0 }}>Trading desk could not start this page</h1>
          <p style={{ fontSize: 14, opacity: 0.75, marginTop: 8 }}>
            Your data is untouched. Try again; the app log has the details.
          </p>
          {error.digest && (
            <p style={{ fontSize: 12, opacity: 0.75 }}>ref {error.digest}</p>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              padding: "10px 22px",
              borderRadius: 9999,
              border: "none",
              background: "#ff8a66",
              color: "#071b2b",
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
