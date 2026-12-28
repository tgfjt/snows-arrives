// 通信できない画面に並べる見本の絵を、アプリが描いた結晶から作る:  pnpm run build && node scripts/samples.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "../tests/serve.mjs";
import { BASE } from "./base.ts";

const dir = path.resolve(import.meta.dirname, "../src/data");
const codes = [...fs.readFileSync(path.join(dir, "samples.ts"), "utf8").matchAll(/^\s+"([\w-]{60,})",$/gm)];
const server = await serve(4778);
const browser = await chromium.launch();
for (const [i, [, code]] of codes.entries()) {
  const page = await browser.newPage({ viewport: { width: 700, height: 700 }, reducedMotion: "reduce" });
  // k は保存した結晶のリンク。落ちおわったところから開く
  await page.goto(`http://localhost:4778${BASE}#k=${code}`);
  await page.click(".two button:first-child:not([disabled])", { timeout: 60_000 });
  await page.waitForSelector('.two [aria-pressed="true"]');
  const url = await page.evaluate(async () => {
    const db = await new Promise((ok) => {
      indexedDB.open("snows-arrives", 1).onsuccess = (e) => ok(e.target.result);
    });
    const [one] = await new Promise((ok) => {
      db.transaction("specimens").objectStore("specimens").getAll().onsuccess = (e) => ok(e.target.result);
    });
    const crystal = new Image();
    crystal.src = one.plate;
    await crystal.decode();
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 240;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    // 絵のまわりの余白を落とす
    g.drawImage(crystal, 30, 30, 500, 500, 0, 0, 240, 240);
    // 夜の空の結晶も、昼の結晶と並べて見劣りしない明るさにそろえる
    const { data } = g.getImageData(0, 0, 240, 240);
    let [sum, ice] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 200) {
        sum += data[i + 1];
        ice++;
      }
    }
    g.clearRect(0, 0, 240, 240);
    g.filter = `brightness(${Math.max(1, 172 / (sum / ice))})`;
    g.drawImage(crystal, 30, 30, 500, 500, 0, 0, 240, 240);
    return c.toDataURL("image/webp", 0.82);
  });
  fs.writeFileSync(path.join(dir, "art", `sample-${i}.webp`), Buffer.from(url.split(",")[1], "base64"));
  await page.context().close();
}
await browser.close();
server.close();
