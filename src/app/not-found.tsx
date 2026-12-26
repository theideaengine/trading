import Link from "next/link";

export default function NotFound() {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "var(--page, #071b2b)" }}>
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
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>404: no such page</h1>
        <p style={{ fontSize: 14, opacity: 0.75, marginTop: 8 }}>That address is not part of Trading desk.</p>
        <Link
          href="/dashboard"
          style={{ display: "inline-block", marginTop: 24, padding: "10px 22px", borderRadius: 9999, background: "#ff8a66", color: "#071b2b", fontSize: 14, textDecoration: "none" }}
        >
          Back to Overview
        </Link>
      </div>
    </div>
  );
}
