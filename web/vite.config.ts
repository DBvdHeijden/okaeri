import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The example titles are most of the catalog, and only the made-up stories of data/sample.ts use them, which a build leaves out.
const smallerCatalog: Plugin = {
  name: "smaller-catalog",
  apply: "build",
  enforce: "pre",
  transform(code, id) {
    if (id.endsWith("/catalog/sources.json")) return JSON.stringify(JSON.parse(code).map((source: object) => ({ ...source, sample: undefined })));
  },
};

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// --mode installed makes the installed okaeri's pages, which ask its Python server for everything. app/web is in git, because
// an install has no Node.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), smallerCatalog],
  resolve: { alias: { "@": at("./src"), ...(mode === "installed" && { "./engine/okaeri": at("./src/data/local.ts") }) } },
  server: {
    fs: { allow: [".."] }, // the fonts and the catalog live beside this folder
    proxy: mode === "installed" ? { "/api": "http://127.0.0.1:12362" } : undefined,
  },
  build: mode === "installed" ? { outDir: at("../app/web"), emptyOutDir: true, copyPublicDir: false } : {},
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
}));
