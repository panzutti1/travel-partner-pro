// The B2B site (corporate.alocation.com.eg): its own small SPA, built apart from the system.
// Reads VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY from the repo's .env (public values only).
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  root: __dirname,
  envDir: path.resolve(__dirname, ".."),
  plugins: [react()],
  build: { outDir: path.resolve(__dirname, "dist"), emptyOutDir: true, sourcemap: false },
});
