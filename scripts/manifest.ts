import type { Plugin } from "vite-plus";
import ja from "../src/text/ja.json" with { type: "json" };
import { BASE } from "./base.ts";

const icon = (src: string, sizes: string, type = "image/png", purpose?: string) => ({
  src: BASE + src,
  sizes,
  type,
  purpose,
});
const body = JSON.stringify(
  {
    name: ja.app.title,
    short_name: ja.app.title,
    description: ja.app.installDescription,
    lang: "ja",
    start_url: BASE,
    display: "standalone",
    background_color: "#0d1626",
    theme_color: "#0d1626",
    icons: [
      icon("icon-192.png", "192x192"),
      icon("icon-512.png", "512x512"),
      icon("icon-512.png", "512x512", "image/png", "maskable"),
      icon("icon.svg", "any", "image/svg+xml"),
    ],
  },
  null,
  2,
);

/** ホーム画面に置くときの名と説明も、言葉の JSON から作る */
export const manifest = (): Plugin => ({
  name: "manifest-from-text",
  applyToEnvironment: (env) => env.name === "client",
  configureServer(server) {
    server.middlewares.use(`${BASE}manifest.webmanifest`, (_, res) => {
      res.setHeader("content-type", "application/manifest+json");
      res.end(body);
    });
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: body });
  },
});
