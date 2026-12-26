import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// The first install builds the database from prisma/migrations only. If the schema gains a table or
// an enum value and the migration is not regenerated, a fresh install would break; this catches it.

const ROOT = path.join(__dirname, "..", "..", "prisma");
const schema = readFileSync(path.join(ROOT, "schema.prisma"), "utf8");
const sql = readdirSync(path.join(ROOT, "migrations"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((d) => readFileSync(path.join(ROOT, "migrations", d.name, "migration.sql"), "utf8"))
  .join("\n");

describe("prisma migrations match the schema", () => {
  it("creates every mapped table", () => {
    const tables = [...schema.matchAll(/@@map\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThan(15);
    for (const t of tables) expect(sql, t).toContain(`CREATE TABLE "${t}"`);
  });

  it("creates every enum value", () => {
    const m = /enum UserRole \{([^}]+)\}/.exec(schema)!;
    const values = m[1].split(/\s+/).filter(Boolean);
    for (const v of values) expect(sql, v).toContain(`'${v}'`);
  });

  it("creates every mapped column of the users table", () => {
    const block = /model User \{([\s\S]*?)\n\}/.exec(schema)![1];
    const cols = [...block.matchAll(/@map\("([a-z_]+)"\)/g)].map((x) => x[1]);
    for (const c of cols) expect(sql, c).toContain(`"${c}"`);
  });

  it("adds the base currency with the old behaviour as the default, and renames the cash flow amount", () => {
    const dir = readFileSync(path.join(ROOT, "migrations", "20261221000000_base_currency", "migration.sql"), "utf8");
    expect(dir).toContain('ALTER TABLE "users" ADD COLUMN "base_currency" TEXT NOT NULL DEFAULT \'EUR\';');
    expect(dir).toContain('ALTER TABLE "cash_flows" RENAME COLUMN "amount_eur" TO "amount";');
    expect(dir).not.toMatch(/DROP|DELETE|TRUNCATE/i);
    expect(schema).toContain('baseCurrency String      @default("EUR") @map("base_currency")');
  });
});
