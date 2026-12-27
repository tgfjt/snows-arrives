// 実際の空（NOAA GFS、2026-12-25 に Open-Meteo の公開バケットから取得）を API の形で返す
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(import.meta.dirname, "skies");
export const NOW = Date.UTC(2026, 11, 25, 23, 10);
export async function mockSky(page, id = "tokyo", { delay = 0, status = 200, body } = {}) {
  await page.route(/open-meteo\.com/, async (r) => {
    if (delay) {
      await new Promise((ok) => {
        setTimeout(ok, delay);
      });
    }
    const url = new URL(r.request().url());
    const lat = Number(url.searchParams.get("latitude"));
    const pick =
      Math.abs(lat - 43.43) < 0.1
        ? "tokachi"
        : Math.abs(lat - 1.29) < 0.2
          ? "singapore"
          : Math.abs(lat - 43.1) < 0.2
            ? "sapporo"
            : id;
    // 過去の日を頼まれたら、本物の API と同じく、頼まれた UTC の日の 0 時から始まる時刻を付けて返す
    const past = url.hostname.startsWith("historical");
    const from = Date.parse(url.searchParams.get("start_date")) / 1000;
    const sky = () => {
      const json = JSON.parse(fs.readFileSync(path.join(dir, `${pick}.json`), "utf8"));
      if (past) {
        json.hourly.time = json.hourly.time.map((_, i) => from + i * 3600);
      }
      return JSON.stringify(json);
    };
    await r.fulfill({
      status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: body ?? sky(),
    });
  });
  await page.route(/openmeteo\.s3/, (r) => r.abort());
}
