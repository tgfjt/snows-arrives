// 審査役に渡す道具。配るフォルダーを受け取り、スマートフォンの画面で開く関数を返す
//   const { open, close } = await review("/path/to/site")
import { chromium, devices } from "playwright";
import { mockSky, NOW } from "./fixture.mjs";
import { serve } from "./serve.mjs";
import { BASE } from "../scripts/base.ts";

export const review = async (dir) => {
  const server = await serve(0, dir);
  const url = `http://localhost:${server.address().port}${BASE}`;
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  /** sky: tokyo nagaoka sapporo tokachi singapore paris。hour: いまから何時間あとを「現在」にするか。network: "ok" | "down" */
  const open = async ({ device = "iPhone 15", sky = "tokyo", hour = 0, network = "ok", path = "", ...rest } = {}) => {
    const context = await browser.newContext({
      ...devices[device],
      locale: "ja-JP",
      timezoneId: "Asia/Tokyo",
      // GPU のない環境でもコマが落ちすぎないようにする
      deviceScaleFactor: 2,
      ...rest,
    });
    const page = await context.newPage();
    await page.clock.install({ time: NOW + hour * 3_600_000 });
    await page.clock.resume();
    if (network === "down") {
      await page.route(/open-meteo\.com|openmeteo\.s3/, (r) => r.abort());
    } else {
      await mockSky(page, sky);
    }
    await page.goto(url + path);
    return page;
  };
  return { open, url, close: () => browser.close().then(() => server.close()) };
};
