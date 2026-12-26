import { describe, expect, it } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NAV_ROUTES, isActivePath, titleFor } from "@/lib/nav";

// Every page with the menu lives in the (app) route group; /login and /setup are outside it.
const APP = join(process.cwd(), "src/app/(app)");
const pagesOnDisk = readdirSync(APP, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(APP, d.name, "page.tsx")))
  .map((d) => `/${d.name}`);

describe("menu", () => {
  it("reaches every page of the app exactly once", () => {
    const listed = NAV_ROUTES.map((r) => r.path);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...pagesOnDisk].sort());
  });

  it("lights up only the page you are on", () => {
    const lit = (path: string) => NAV_ROUTES.filter((r) => isActivePath(path, r.path)).map((r) => r.path);
    expect(lit("/risk")).toEqual(["/risk"]);
    expect(lit("/risk-sheet")).toEqual(["/risk-sheet"]);
    expect(lit("/learn/stops")).toEqual(["/learn"]);
  });
});

describe("page titles", () => {
  it("names every menu page after its menu entry", () => {
    for (const r of NAV_ROUTES) expect(titleFor(r.path)).toBe(`${r.label} | Trading desk`);
  });
  it("names the pages that are not in the menu", () => {
    expect(titleFor("/stock/aapl")).toBe("AAPL | Trading desk");
    expect(titleFor("/learn/stops")).toBe("Learn | Trading desk");
    expect(titleFor("/somewhere")).toBe("Trading desk");
  });
});
