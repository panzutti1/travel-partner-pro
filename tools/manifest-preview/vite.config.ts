// Preview harness for «كشف الوصول» (validation only, never deployed): mounts the real ManifestPage
// with a mocked signed-in user and mocked API answers, so CI can screenshot it in both themes.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");

export default defineConfig({
  root: here,
  envDir: repo,
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@\/lib\/auth$/, replacement: path.join(here, "auth-mock.tsx") },
      { find: /^@\//, replacement: `${path.join(repo, "src")}/` },
    ],
  },
  build: { outDir: path.join(repo, ".preview-dist"), emptyOutDir: true },
  preview: { port: 4173, strictPort: true },
});
