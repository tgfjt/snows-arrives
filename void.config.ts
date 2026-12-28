import { defineConfig } from "void/config";
import { BASE } from "./scripts/base.ts";
import ja from "./src/text/ja.json" with { type: "json" };

export default defineConfig({
  output: "static",
  routing: { typedRoutes: true },
  worker: { compatibility_date: "2026-03-24" },
  head: {
    title: ja.app.title,
    htmlAttrs: { lang: "ja" },
    meta: [
      { charset: "utf8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "description", content: ja.app.description },
      { name: "theme-color", content: "#dbe4ec", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#0d1626", media: "(prefers-color-scheme: dark)" },
      { property: "og:title", content: ja.app.title },
      { property: "og:description", content: ja.app.description },
      { property: "og:type", content: "website" },
    ],
    link: [
      ...["snow-sans-400", "snow-sans-500"].map((name) => ({
        rel: "preload",
        href: `${BASE}fonts/${name}.woff2`,
        as: "font",
        type: "font/woff2",
        crossorigin: "anonymous",
      })),
      { rel: "icon", href: `${BASE}icon.svg`, type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: `${BASE}icon-180.png` },
      { rel: "manifest", href: `${BASE}manifest.webmanifest` },
    ],
  },
});
