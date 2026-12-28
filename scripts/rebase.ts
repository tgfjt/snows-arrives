// Void が HTML に書く部品の参照は、いつもドメインの直下を指す。ビルドのあとで、サイトを置くパスに合わせる
import fs from "node:fs";
import path from "node:path";
import { BASE } from "./base.ts";

const dir = path.resolve(import.meta.dirname, "../dist/client");
for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".html"))) {
  const file = path.join(dir, name);
  const html = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, html.replaceAll(/((?:href|src)=")\/assets\//g, `$1${BASE}assets/`));
}
