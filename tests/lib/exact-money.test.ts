import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The money boundary: every decimal column of the schema is converted to a number in ONE place
// (src/lib/prisma.ts), and the migration covers exactly the same columns with the same scales.

vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: class {} }));
vi.mock("@prisma/client", () => ({
  PrismaClient: class {
    $extends() {
      return {};
    }
  },
}));

const { decimalToNumber, exactMoney } = await vi.importActual<typeof import("@/lib/prisma")>("@/lib/prisma");

const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8");
const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261220000000_exact_money/migration.sql"), "utf8");

/** Columns renamed by migrations that run after exact_money, as "table.old" -> "table.new". */
function laterRenames(): Map<string, string> {
  const dirs = readdirSync(join(process.cwd(), "prisma/migrations"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name > "20261220000000_exact_money")
    .map((d) => d.name)
    .sort();
  const out = new Map<string, string>();
  for (const d of dirs) {
    const sql = readFileSync(join(process.cwd(), "prisma/migrations", d, "migration.sql"), "utf8");
    for (const m of sql.matchAll(/ALTER TABLE "(\w+)" RENAME COLUMN "(\w+)" TO "(\w+)";/g)) out.set(`${m[1]}.${m[2]}`, `${m[1]}.${m[3]}`);
  }
  return out;
}

interface Column {
  model: string;
  field: string;
  column: string;
  precision: number;
  scale: number;
}

function decimalColumns(): Column[] {
  const out: Column[] = [];
  let model = "";
  for (const line of schema.split(/\r?\n/)) {
    const m = /^model (\w+) \{/.exec(line);
    if (m) model = m[1];
    const f = /^\s+(\w+)\s+Decimal\??\s+@db\.Decimal\((\d+),\s*(\d+)\)(.*)$/.exec(line);
    if (f) {
      const map = /@map\("(\w+)"\)/.exec(f[4]);
      out.push({ model, field: f[1], column: map ? map[1] : f[1], precision: Number(f[2]), scale: Number(f[3]) });
    }
  }
  return out;
}

const lowerFirst = (s: string) => s[0].toLowerCase() + s.slice(1);

describe("decimalToNumber", () => {
  it("passes numbers, null and undefined through and converts decimals", () => {
    expect(decimalToNumber(5)).toBe(5);
    expect(decimalToNumber(null)).toBeNull();
    expect(decimalToNumber(undefined as never)).toBeUndefined();
    expect(decimalToNumber({ toNumber: () => 12.5 } as never)).toBe(12.5);
  });
});

describe("schema decimals", () => {
  const cols = decimalColumns();

  it("has no Decimal without a precision, and only measurements left as Float", () => {
    expect(schema.split(/\r?\n/).filter((l) => /^\s+\w+\s+Decimal\??\s*$/.test(l))).toEqual([]);
    const floats = schema.split(/\r?\n/).filter((l) => /^\s+\w+\s+Float\??/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
    expect(floats.sort()).toEqual(["adjclose", "close", "healthPct", "high", "low", "perEur", "rate", "threshold", "weight"]);
  });

  it("uses scale 8 for quantities and prices and scale 4 for cash amounts", () => {
    expect(cols).toHaveLength(31);
    for (const c of cols) {
      if (["shares", "avgCost", "currentPrice", "price", "grossRate", "costBasis", "closePrice", "plannedStop", "plannedTarget", "targetPrice", "marketValue", "unrealizedPnl"].includes(c.field)) {
        expect(c.scale, `${c.model}.${c.field}`).toBe(8);
      } else {
        expect(c.scale, `${c.model}.${c.field}`).toBe(4);
      }
      expect(c.precision - c.scale, `${c.model}.${c.field}`).toBeGreaterThanOrEqual(12);
    }
  });

  it("is converted to a number by the client extension, field by field", () => {
    const ext = exactMoney.result as Record<string, Record<string, { needs: Record<string, true>; compute: (row: never) => unknown }>>;
    const covered = Object.entries(ext).flatMap(([m, fields]) => Object.keys(fields).map((f) => `${m}.${f}`));
    const wanted = cols.map((c) => `${lowerFirst(c.model)}.${c.field}`);
    expect(covered.sort()).toEqual(wanted.sort());
    for (const c of cols) {
      const def = ext[lowerFirst(c.model)][c.field];
      expect(def.needs).toEqual({ [c.field]: true });
      const dec = { toNumber: () => 1.5 };
      expect(def.compute({ [c.field]: dec } as never)).toBe(1.5);
    }
  });

  it("keeps null for optional columns", () => {
    const optional = schema.split(/\r?\n/).filter((l) => /Decimal\?\s+@db/.test(l)).length;
    expect(optional).toBeGreaterThan(10);
    const ext = exactMoney.result as Record<string, Record<string, { compute: (row: never) => unknown }>>;
    expect(ext.portfolio.cash.compute({ cash: null } as never)).toBeNull();
    expect(ext.lot.realizedGain.compute({ realizedGain: null } as never)).toBeNull();
  });
});

describe("migration 20261220000000_exact_money", () => {
  const cols = decimalColumns();

  it("converts exactly the schema's decimal columns to the schema's precision and scale", () => {
    const renames = laterRenames();
    const alters = [...migration.matchAll(/ALTER TABLE "(\w+)" ALTER COLUMN "(\w+)" SET DATA TYPE DECIMAL\((\d+), (\d+)\) USING "\w+"::numeric;/g)].map(
      (m) => `${renames.get(`${m[1]}.${m[2]}`) ?? `${m[1]}.${m[2]}`}:${m[3]},${m[4]}`,
    );
    const tables: Record<string, string> = {};
    let model = "";
    for (const line of schema.split(/\r?\n/)) {
      const m = /^model (\w+) \{/.exec(line);
      if (m) model = m[1];
      const t = /@@map\("(\w+)"\)/.exec(line);
      if (t) tables[model] = t[1];
    }
    const wanted = cols.map((c) => `${tables[c.model]}.${c.column}:${c.precision},${c.scale}`);
    expect(alters.sort()).toEqual(wanted.sort());
  });

  it("checks every column for digits it would lose before changing anything", () => {
    const checked = [...migration.matchAll(/\['(\w+)', '(\w+)', '(\d+)'\]/g)].map((m) => `${m[1]}.${m[2]}:${m[3]}`);
    expect(checked).toHaveLength(31);
    const firstAlter = migration.indexOf("ALTER TABLE");
    expect(migration.indexOf("RAISE EXCEPTION")).toBeGreaterThan(-1);
    expect(migration.indexOf("RAISE EXCEPTION")).toBeLessThan(firstAlter);
  });

  it("puts the default 0 back on the five columns that have one", () => {
    expect([...migration.matchAll(/SET DEFAULT 0;/g)]).toHaveLength(5);
    expect([...migration.matchAll(/DROP DEFAULT;/g)]).toHaveLength(5);
  });
});
