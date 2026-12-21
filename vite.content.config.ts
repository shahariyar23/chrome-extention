import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root,
  publicDir: false,
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: false,
    rollupOptions: {
      input: resolve(root, "src/content/index.ts"),
      output: {
        format: "iife",
        name: "MyJobAutofillContent",
        entryFileNames: "content.js",
      },
    },
  },
});
