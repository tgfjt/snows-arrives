// アイコンを、アプリが描いた本物の結晶から作る:  pnpm run build && node scripts/icon.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { mockSky, NOW } from "../tests/fixture.mjs";
import { serve } from "../tests/serve.mjs";
import { BASE } from "./base.ts";

const out = path.resolve(import.meta.dirname, "../public");
const server = await serve(4777);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 700 }, reducedMotion: "reduce" });
await page.clock.install({ time: NOW });
await page.clock.resume();
await mockSky(page, process.argv[2] ?? "nagaoka");
await page.goto(`http://localhost:4777${BASE}`);
await page.waitForSelector(".handle");
await page.click(".where");
await page.locator(".strip input").fill(process.argv[3] ?? "120");
await page.keyboard.press("Escape");
await page.waitForTimeout(400);
await page.waitForSelector(".acts .capsule:not([disabled])");
await page.evaluate(() => scrollTo(0, 1e7));
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelector(".acts .capsule").click());
await page.waitForTimeout(1500);
const icons = await page.evaluate(async () => {
  const db = await new Promise((ok) => {
    indexedDB.open("snows-arrives", 1).onsuccess = (e) => ok(e.target.result);
  });
  const [one] = await new Promise((ok) => {
    db.transaction("specimens").objectStore("specimens").getAll().onsuccess = (e) => ok(e.target.result);
  });
  const crystal = new Image();
  crystal.src = one.plate;
  await crystal.decode();
  return [512, 192, 180].map((n) => {
    const c = document.createElement("canvas");
    c.width = n;
    c.height = n;
    const g = c.getContext("2d");
    const sky = g.createLinearGradient(0, 0, 0, n);
    for (const [at, colour] of [
      [0, "#2b5078"],
      [1, "#6f9cc4"],
    ]) {
      sky.addColorStop(at, colour);
    }
    g.fillStyle = sky;
    g.fillRect(0, 0, n, n);
    g.imageSmoothingQuality = "high";
    // 枝先は枠の外へ出し、中心を右下へずらす。小さくしても、六角と枝が残る寄りかた
    const s = n * 1.8;
    // 結晶の格子の段を、縁のにじみとして均す
    g.filter = `brightness(1.14) blur(${n * 0.0022}px)`;
    g.drawImage(crystal, n * 0.7 - s / 2, n * 0.7 - s / 2, s, s);
    g.filter = "none";
    // 年輪は、小さくすると消えるので引き直す
    g.lineJoin = "round";
    for (const [r, alpha] of [
      [0.055, 0.8],
      [0.115, 0.6],
      [0.175, 0.42],
    ]) {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        g.lineTo(n * (0.7 + r * Math.sin(a)), n * (0.7 + r * Math.cos(a)));
      }
      g.closePath();
      g.lineWidth = n * 0.011;
      g.strokeStyle = `rgb(43 80 120 / ${alpha})`;
      g.stroke();
    }
    return [n, c.toDataURL("image/png")];
  });
});
for (const [n, url] of icons) {
  fs.writeFileSync(path.join(out, `icon-${n}.png`), Buffer.from(url.split(",")[1], "base64"));
}
await browser.close();
server.close();
