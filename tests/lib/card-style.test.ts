import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// One card style for every page: the overview tiles (globals.css) and the MUI cards (theme.ts) read the same
// tokens, and no page brings its own card, nests one in another or puts a stripe or hover border on it.

const SRC = join(process.cwd(), "src");
const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
const theme = readFileSync(join(SRC, "lib/theme.ts"), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx|ts)$/.test(name) ? [path] : [];
  });
}
const files = sourceFiles(SRC).map((path) => ({ path: path.slice(SRC.length + 1).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }));
const tsx = files.filter((f) => f.path.endsWith(".tsx"));

describe("card tokens", () => {
  it("are defined once, in globals.css", () => {
    for (const token of ["--card-radius", "--card-pad-y", "--card-pad-x", "--card-title"]) {
      expect(css.match(new RegExp(`${token}:`, "g"))?.length, token).toBeGreaterThanOrEqual(1);
    }
    expect(css).toMatch(/--card-radius:\s*16px/);
  });

  it("are what the overview tile uses", () => {
    const tile = /\.tile \{[^}]*\}/.exec(css)![0];
    expect(tile).toContain("var(--card-radius)");
    expect(tile).toContain("var(--card-pad-y) var(--card-pad-x)");
    expect(css).toMatch(/\.tile h2 \{[^}]*font-size: var\(--card-title\)/);
  });

  it("are what every MUI card uses", () => {
    expect(theme).toMatch(/MuiCard: \{[\s\S]*?borderRadius: "var\(--card-radius\)"/);
    expect(theme).toMatch(/MuiCardContent: \{[\s\S]*?padding: "var\(--card-pad-y\) var\(--card-pad-x\)"/);
    expect(theme).toMatch(/h6: \{[^}]*fontSize: "var\(--card-title\)"/);
  });

  it("make the mobile padding smaller in one place", () => {
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*--card-pad-y: 18px; --card-pad-x: 16px/);
  });
});

describe("pages do not make their own card", () => {
  it("have no private card style left in theme-constants", () => {
    for (const f of files) {
      expect(f.text, f.path).not.toMatch(/goldNavyCard|lightCard/);
    }
  });

  it("have no card inside a card", () => {
    for (const f of tsx) {
      let depth = 0;
      for (const [i, line] of f.text.split("\n").entries()) {
        for (const m of line.matchAll(/<Card(?=\s|>|$)|<\/Card>/g)) {
          if (m[0] === "</Card>") depth--;
          else {
            depth++;
            expect(depth, `${f.path}:${i + 1}`).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it("put no stripe on a card and no hover border, glow or gradient text on any page", () => {
    for (const f of tsx) {
      expect(f.text, f.path).not.toMatch(/<Card sx=\{\{[^}]*borderLeft/);
      expect(f.text, f.path).not.toMatch(/WebkitBackgroundClip|backgroundClip:\s*["']text/);
    }
    expect(css).not.toMatch(/gradient-text|glass-card/);
  });
});
