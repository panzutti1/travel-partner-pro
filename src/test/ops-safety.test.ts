// Production-safety guards that live in the repo (see AGENTS.md «Production database»). Reads files only.
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const md5 = (p: string) =>
  createHash("md5")
    .update(readFileSync(join(root, p)))
    .digest("hex");
const PROD_REF = "xdirzjppdtluoovzhnul";

describe("live-only migrations", () => {
  const dir = "supabase/migrations-live-only";
  const files = readdirSync(join(root, dir)).filter((f) => f.endsWith(".sql"));

  it("keeps the 12 production-only migrations, byte for byte as production recorded them", () => {
    expect(files).toHaveLength(12);
    const sums = read(`${dir}/MD5SUMS`)
      .trim()
      .split("\n")
      .map((l) => l.split(/\s+/));
    expect(sums).toHaveLength(12);
    for (const [sum, name] of sums) expect(md5(`${dir}/${name}`), name).toBe(sum);
  });

  it("never sits in the replay folder (the CLI would run it again)", () => {
    const replay = new Set(
      readdirSync(join(root, "supabase/migrations")).map((f) => f.replace(/^\d{14}_/, "")),
    );
    for (const f of files) expect(replay.has(f.replace(/^\d{14}_/, "")), f).toBe(false);
  });

  it("matches production history versions (14-digit prefix = production's own version)", () => {
    for (const f of files) expect(f).toMatch(/^202611\d{8}_[a-z0-9_]+\.sql$/);
  });
});

describe("environment separation", () => {
  it("ignores backups, dumps and environment overrides", () => {
    const gi = read(".gitignore");
    for (const rule of [
      "*.dump",
      "*.tar.gpg",
      "vx-backups/",
      ".env.*",
      "!.env.staging.example",
      "auth_config*.json",
    ])
      expect(gi).toContain(rule);
  });

  it("the staging example never names the production project", () => {
    expect(read(".env.staging.example")).not.toContain(PROD_REF);
  });

  it("build:staging checks the env first and the bundle last", () => {
    const s = JSON.parse(read("package.json")).scripts["build:staging"] as string;
    expect(s.indexOf("check-env.mjs staging")).toBeGreaterThanOrEqual(0);
    expect(s.indexOf("check-env.mjs staging")).toBeLessThan(s.indexOf("vite build --mode staging"));
    expect(s.indexOf("vite build --mode staging")).toBeLessThan(s.indexOf("check-no-prod-ref.sh"));
  });
});

describe("deploy separation", () => {
  const prod = read(".github/workflows/deploy-cpanel.yml");
  const staging = read(".github/workflows/deploy-staging.yml");

  it("production still deploys only from main, with its own audience", () => {
    expect(prod).toMatch(/branches: \[main\]/);
    expect(prod).toContain('audience=valleyx-deploy"');
    expect(prod).not.toContain("staging");
  });

  it("staging deploys only from the staging branch, its own audience, never the production host", () => {
    expect(staging).toMatch(/branches: \[staging\]/);
    expect(staging).toContain("audience=valleyx-deploy-staging");
    expect(staging).not.toMatch(/https:\/\/system\.alocation\.com\.eg/);
    expect(staging).toContain("bun run build:staging");
    expect(staging).toContain("check-no-prod-ref.sh .output/public");
  });

  it("the staging receiver accepts only the staging branch and audience", () => {
    const r = read("deploy/receiver-staging.php");
    expect(r).toContain("const REF = 'refs/heads/staging';");
    expect(r).toContain("const AUDIENCE = 'valleyx-deploy-staging';");
    const p = read("deploy/receiver.php");
    expect(p).toContain("const REF = 'refs/heads/main';");
    expect(p).toContain("const AUDIENCE = 'valleyx-deploy';");
  });
});

describe("ops scripts", () => {
  it("every restore / write script refuses production through the shared guard", () => {
    for (const f of ["ops/restore/restore-local.sh", "ops/ci/db-tests.sh"]) {
      const s = read(f);
      expect(s, f).toMatch(/require_(local|staging)_target/);
    }
    expect(read("ops/restore/neutralize.sql")).toContain("current_setting('vx.env', true)");
  });

  it("production exports are forced read-only", () => {
    const b = read("ops/backup/backup.sh");
    expect(b).toContain("default_transaction_read_only=on");
    expect(b).not.toMatch(/\b(db push|db reset|migration repair|functions deploy|secrets set)\b/);
  });

  it("the guard script exists for CLI use", () => {
    expect(existsSync(join(root, "ops/supabase-safe.sh"))).toBe(true);
  });
});
