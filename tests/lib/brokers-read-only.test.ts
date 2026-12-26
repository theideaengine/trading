import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// The app only READS from brokers. These checks fail the build if a code path that could place,
// change or cancel an order is ever added: broker hosts may appear in one file only, that file
// sends no request with a body or a non-GET method, and only read-only Trading 212 paths are used.

const SRC = path.join(__dirname, "..", "..", "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

const files = walk(SRC).map((p) => ({ p: path.relative(SRC, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") }));
const BROKER_HOST = /trading212\.com|interactivebrokers\.com/;

describe("broker access is read-only", () => {
  const brokerFiles = files.filter((f) => BROKER_HOST.test(f.text));

  it("only lib/services/brokerSync.ts talks to a broker host", () => {
    expect(brokerFiles.map((f) => f.p)).toEqual(["lib/services/brokerSync.ts"]);
  });

  it("brokerSync.ts sends no method, request body or order endpoint", () => {
    const text = brokerFiles[0].text;
    expect(text).not.toMatch(/method\s*:/);
    expect(text).not.toMatch(/JSON\.stringify|FormData/);
    expect(text).not.toMatch(/equity\/orders/);
    expect(text).not.toMatch(/placeOrder|submitOrder|createOrder|cancelOrder|iserver/i);
  });

  it("uses only these Trading 212 paths: account summary, positions, and history", () => {
    // Every string that starts with a slash, so a path outside /equity cannot slip past the list.
    const paths = [...brokerFiles[0].text.matchAll(/["'`](\/[a-z][\w/-]*)["'`?$]/g)].map((m) => m[1]);
    expect(paths).toHaveLength(5);
    for (const p of paths) {
      expect(p).toMatch(/^\/equity\/(account\/summary|positions|history\/(orders|dividends|transactions))$/);
    }
  });
});
