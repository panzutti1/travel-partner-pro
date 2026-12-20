// The public corporate site (owner 2026-12-20: «<domain>/corporate», no login): its own small SPA, built apart from the
// system into corporate/dist, served under /corporate/ (VITE_CORPORATE_BASE overrides it). Reads only the anon
// corp_site_* RPCs with the public Supabase URL / publishable key from the repo's .env.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  root: __dirname,
  base: process.env["VITE_CORPORATE_BASE"] || "/corporate/",
  envDir: path.resolve(__dirname, ".."),
  plugins: [react()],
  build: { outDir: path.resolve(__dirname, "dist"), emptyOutDir: true, sourcemap: false },
});
