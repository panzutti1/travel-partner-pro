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

describe("staging workflow access (pre-merge review F7)", () => {
  const wf = read(".github/workflows/deploy-staging.yml");
  const job = (name: string) => {
    const start = wf.indexOf(`\n  ${name}:\n`);
    const next = wf.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
    return wf.slice(start, next < 0 ? undefined : start + 1 + next);
  };

  it("every job runs only on the staging branch, also when started by hand", () => {
    for (const name of ["checks", "db-tests", "deploy"]) {
      expect(job(name)).toContain("if: github.ref == 'refs/heads/staging'");
    }
  });

  it("the staging database secret and the deploy token live behind the «staging» environment", () => {
    expect(job("db-tests")).toContain("environment: staging");
    expect(job("deploy")).toContain("environment: staging");
    expect(job("checks")).not.toContain("secrets.");
    expect(job("checks")).not.toContain("id-token");
    expect(job("db-tests")).not.toContain("id-token");
  });

  it("the database tests only accept the staging project named by its variable", () => {
    expect(job("db-tests")).toContain("VX_STAGING_REF: ${{ vars.STAGING_SUPABASE_PROJECT_ID }}");
  });
});

describe("database test runner (pre-merge review F2 / F3)", () => {
  const runner = read("ops/ci/db-tests.sh");

  it("checks every file before running it and judges the output strictly", () => {
    expect(runner).toContain("vxguard sql-check");
    expect(runner).toContain("vxguard verdict");
    expect(runner).toContain("ON_ERROR_ROLLBACK=on");
    expect(runner).toContain(
      `-c "SELECT pg_catalog.format('VX-TX-START %s', pg_catalog.txid_current())" "\${stmts[@]}"`,
    );
    expect(runner).toContain(
      `-c "SELECT pg_catalog.format('$sentinel %s', pg_catalog.txid_current())" -c 'ROLLBACK'`,
    );
    expect(runner).toContain("standard_conforming_strings=on");
    expect(runner).toContain("client_encoding=UTF8");
    // each statement is its own -c: no psql meta-commands or :variable substitution, never -f
    expect(runner).toContain('stmts+=(-c "$st")');
    expect(runner).not.toMatch(/psql[^\n]*-f /);
  });

  it("refuses a database role that could act outside the transaction", () => {
    for (const s of [
      "rolsuper",
      "has_database_privilege(current_database(), 'CREATE')",
      "pg_execute_server_program",
      "dblink",
    ]) {
      expect(runner).toContain(s);
    }
    expect(runner).toContain('[ "$pre" = "0,0,0,0,0,0" ] || die');
    expect(runner).toContain("pg_has_role(current_user, r.oid, 'MEMBER')");
  });

  it("never passes the database password on the command line", () => {
    expect(runner).toContain('PGPASSWORD="$STAGING_PASS"');
    expect(runner).not.toMatch(/psql "\$STAGING_DB_URL"/);
  });
});
