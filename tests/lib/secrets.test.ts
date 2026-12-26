import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// Who can read which key: each service mounts a volume with only the secrets it needs
// (docker-compose.yml, docker/secrets.sh).

const ROOT = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");

const NEEDS: Record<string, string[]> = {
  db: ["app_db_password", "postgres_password"],
  migrate: ["postgres_password"],
  redis: ["redis_password"],
  app: ["app_db_password", "cron_secret", "jwt_secret", "redis_password"],
};
const ALL = ["app_db_password", "cron_secret", "jwt_secret", "postgres_password", "redis_password"];

/** What a service of docker-compose.yml mounts at the secrets path. */
function secretsVolumesOf(service: string): string[] {
  const block = new RegExp(`\\n  ${service}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|\\nvolumes:\\n)`).exec(read("docker-compose.yml"));
  if (!block) throw new Error(`no service ${service}`);
  return [...block[1].matchAll(/^ {6}- ([a-z_]*secrets):\/\S+/gm)].map((m) => m[1]);
}

const hasSh = spawnSync("sh", ["-c", "exit 0"]).status === 0;
const dirs: string[] = [];

function makeDirs() {
  const root = mkdtempSync(path.join(tmpdir(), "secrets-"));
  dirs.push(root);
  const main = path.join(root, "main");
  const share = path.join(root, "share");
  mkdirSync(main);
  for (const service of Object.keys(NEEDS)) mkdirSync(path.join(share, service), { recursive: true });
  return { main, share };
}

function run(main: string, share: string) {
  const posix = (p: string) => p.replace(/\\/g, "/");
  const res = spawnSync("sh", [posix(path.join(ROOT, "docker/secrets.sh"))], {
    env: { ...process.env, SECRETS_DIR: posix(main), SHARE_DIR: posix(share) },
    encoding: "utf8",
  });
  expect(res.status, res.stderr).toBe(0);
}

const value = (dir: string, name: string) => readFileSync(path.join(dir, name), "utf8");

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("secrets per service", () => {
  it.each(Object.keys(NEEDS))("%s mounts only its own volume", (service) => {
    expect(secretsVolumesOf(service)).toEqual([`${service}_secrets`]);
  });

  it.skipIf(!hasSh)("a new installation gives each service exactly the files it needs", () => {
    const { main, share } = makeDirs();
    run(main, share);
    expect(readdirSync(main).sort()).toEqual(ALL);
    for (const [service, names] of Object.entries(NEEDS)) {
      expect(readdirSync(path.join(share, service)).sort(), service).toEqual(names);
      for (const name of names) expect(value(path.join(share, service), name)).toBe(value(main, name));
    }
  });

  it.skipIf(!hasSh)("an installation from before the split keeps every key, also when the script runs again", () => {
    const { main, share } = makeDirs();
    for (const name of ALL) writeFileSync(path.join(main, name), `old-${name}`);
    run(main, share);
    run(main, share);
    for (const name of ALL) expect(value(main, name)).toBe(`old-${name}`);
    for (const [service, names] of Object.entries(NEEDS)) {
      for (const name of names) expect(value(path.join(share, service), name)).toBe(`old-${name}`);
    }
  });
});
