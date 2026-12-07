#!/usr/bin/env node
// Valley X — check which Supabase project a build mode would talk to, BEFORE building.
//   node ops/env/check-env.mjs <mode>        e.g. staging | development | production
// Uses Vite's own loader (same files and precedence as `vite build --mode <mode>`:
// .env < .env.local < .env.<mode> < .env.<mode>.local, then real environment variables win).
// Prints variable NAMES and the project reference only — never a key.
// Fails when mode is not "production" and anything still points at the production project, or when a value is missing.
import { loadEnv } from "vite";

const PROD_REF = "xdirzjppdtluoovzhnul"; // fixed on purpose: never taken from the environment
const mode = process.argv[2];
if (!mode) {
  console.error("usage: node ops/env/check-env.mjs <mode>");
  process.exit(2);
}
const names = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_PROJECT_ID",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_PROJECT_ID",
];
const env = { ...loadEnv(mode, process.cwd(), ""), ...pick(process.env) };
const refOf = (url) => (/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(url || "") || [])[1] || "";

let bad = 0;
const say = (ok, msg) => {
  console.log(`${ok ? "ok  " : "STOP"} ${msg}`);
  if (!ok) bad++;
};
for (const n of names.filter((n) => n.startsWith("VITE_")))
  say(Boolean(env[n]), `${n} ${env[n] ? "is set" : "is missing"}`);
const ref = refOf(env.VITE_SUPABASE_URL);
say(Boolean(ref), `VITE_SUPABASE_URL is a Supabase project URL${ref ? ` (project ${ref})` : ""}`);
say(
  !env.VITE_SUPABASE_PROJECT_ID || env.VITE_SUPABASE_PROJECT_ID === ref,
  "VITE_SUPABASE_PROJECT_ID matches the URL",
);
if (mode !== "production") {
  for (const n of names) {
    const v = env[n] || "";
    say(!v.includes(PROD_REF), `${n} does not point at production`);
  }
  // production's publishable key does not contain the project ref: compare it with the tracked .env's (never printed)
  const prodKeys = new Set(
    ["VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY"]
      .map((n) => loadEnv("production", process.cwd(), "")[n])
      .filter(Boolean),
  );
  for (const n of ["VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY"])
    if (env[n]) say(!prodKeys.has(env[n]), `${n} is not production's key`);
}
console.log(
  bad ? `\n${bad} problem(s) for mode "${mode}"` : `\nmode "${mode}" talks to project ${ref}`,
);
process.exit(bad ? 1 : 0);

function pick(e) {
  const out = {};
  for (const n of names) if (e[n] !== undefined) out[n] = e[n];
  return out;
}
