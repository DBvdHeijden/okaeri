import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The example titles are most of the catalog, and only the made-up stories of data/sample.ts use them.
// Leave this plugin out to build with those.
const smallerCatalog: Plugin = {
  name: "smaller-catalog",
  apply: "build",
  enforce: "pre",
  transform(code, id) {
    if (id.endsWith("/catalog/sources.json")) return JSON.stringify(JSON.parse(code).map((source: object) => ({ ...source, sample: undefined })));
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), smallerCatalog],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { fs: { allow: [".."] } }, // the fonts and the catalog live beside this folder
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
});
