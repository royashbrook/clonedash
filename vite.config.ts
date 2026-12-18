import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readFileSync } from "node:fs";
export default defineConfig({
  plugins: [
    svelte(),
    {
      name: "build-marker",
      transformIndexHtml: (html) =>
        html.replaceAll(
          "%CLONEDASH_BUILD%",
          process.env.CLONEDASH_BUILD || "development",
        ),
    },
    {
      // The favicon is inline: Chrome's own favicon fetch for a freshly updated page can land
      // on the old service worker while it is being stopped for the new one, restart it, and
      // leave the new one waiting for 5 minutes (#179). Read from public/icon.svg so they never drift.
      name: "inline-favicon",
      transformIndexHtml: (html) =>
        html.replaceAll(
          "%CLONEDASH_ICON%",
          "data:image/svg+xml," +
            encodeURIComponent(
              readFileSync(new URL("public/icon.svg", import.meta.url), "utf8"),
            ),
        ),
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(
      process.env.CLONEDASH_VERSION || "development",
    ),
    __BUILD_ID__: JSON.stringify(process.env.CLONEDASH_BUILD || "development"),
    __SOURCE_SHA__: JSON.stringify(
      process.env.CLONEDASH_SOURCE || "development",
    ),
  },
  server: { host: "127.0.0.1", port: 4192, strictPort: true },
  preview: {
    host: "127.0.0.1",
    port: Number(process.env.PORT || 4191),
    strictPort: true,
  },
  build: {
    target: "es2022",
    manifest: true,
    license: { fileName: "licenses.md" },
    rolldownOptions: {
      preserveEntrySignatures: "strict",
      input: { app: "index.html", sw: "src/sw.ts", music: "src/music.ts" },
      output: {
        entryFileNames: (chunk) =>
          ["sw", "music"].includes(chunk.name)
            ? "[name].js"
            : "assets/[name]-[hash].js",
        postBanner: "/* Bundled dependency licenses: /licenses.md */",
      },
    },
  },
});
