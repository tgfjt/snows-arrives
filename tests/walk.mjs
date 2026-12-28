// 本物のブラウザーで全機能・全状態を歩き、期待と違えば失敗にする。画面は shots/ に残す。
//   pnpm run build && node tests/walk.mjs [名前の一部 ...]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { NOW, mockSky } from "./fixture.mjs";
import { serve } from "./serve.mjs";
import { BASE } from "../scripts/base.ts";
import ja from "../src/text/ja.json" with { type: "json" };

const axe = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const shots = path.resolve(import.meta.dirname, "../shots");
fs.mkdirSync(shots, { recursive: true });
const port = 4300 + Math.floor(Math.random() * 500);
const base = `http://localhost:${port}${BASE}`;
const server = await serve(port);
const browser = await chromium.launch({
  args: ["--js-flags=--expose-gc", "--autoplay-policy=no-user-gesture-required"],
});

/** 言葉の JSON にある文を、差しこみの所だけ何でもよい形で探す。文言を直してもテストは変えずにすむ */
const like = (...texts) =>
  new RegExp(
    texts.map((s) => s.replaceAll(/[.*+?^$()|[\]\\]/g, String.raw`\$&`).replaceAll(/\{[^}]*\}/g, ".+")).join("|"),
  );
const above = (place) => ja.header.heading.replace("{place}", place);
const boxWith = (count) => ja.tools.boxWithCount.replace("{count}", count);

/** 何回描いたかを数える */
const counted = () => {
  window.frames_ = 0;
  const r = window.requestAnimationFrame;
  window.requestAnimationFrame = (f) =>
    r.call(window, (n) => {
      window.frames_++;
      f(n);
    });
};

const eq = (a, b, what) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`${what}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  }
};
const ok = (v, what) => {
  if (!v) {
    throw new Error(what);
  }
};

const steps = {
  ready: (p) =>
    p.waitForFunction(
      (none) =>
        document.querySelector(".handle") ||
        document.querySelector(".card h2")?.textContent.replaceAll("\u200B", "").includes(none),
      ja.letter.title.none,
      { timeout: 45_000 },
    ),
  // f: 0..1 は空の中、1..2 は着地
  at: async (p, f, wait = 900) => {
    await p.evaluate((f) => {
      const H = document.querySelector("canvas.view").clientHeight;
      const F = document.querySelector(".fall").offsetHeight - H;
      scrollTo({ top: f <= 1 ? F * f : F + H * (f - 1), behavior: "instant" });
    }, f);
    await p.waitForTimeout(wait);
  },
  /** 着地した結晶が、置き場に落ち着くまで待つ */
  rest: async (p) => {
    await steps.at(p, 2, 300);
    const where = () => p.locator(".handle").evaluate((e) => e.style.cssText);
    for (let was = "", i = 0; i < 40 && was !== (was = await where()); i++) {
      await p.waitForTimeout(400);
    }
  },
  /** 記録の i 番目の時刻へ。記録は東京の 12 月 25 日午前 9 時から始まる */
  hour: async (p, i) => {
    await p.locator(".time").click();
    await p
      .locator(".days button")
      .nth(Math.floor((9 + i) / 24))
      .click();
    await p.locator(".strip input").fill(String((9 + i) % 24));
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector("dialog[open]"));
    await p.evaluate(() => document.activeElement?.blur());
    await p.waitForTimeout(250);
  },
  /** 画面の字。改行の位置を決めるための見えない印は除く */
  text: async (p, sel) => (await p.locator(sel).first().innerText()).replaceAll(/[\u200B\u2060]/g, ""),
  /** 触れている部分の高度を伝える文が出るまで待つ */
  reading: (p, on = true) =>
    p.waitForFunction(
      ([head, on]) =>
        (document.querySelector(".touch")?.innerText ?? "").replaceAll(/[\u200B\u2060]/g, "").startsWith(head) === on,
      [ja.letter.reading.split("{")[0], on],
      { timeout: 6000 },
    ),
  /** 題の下の日時。間隔のための空白は除く */
  when: async (p) => (await steps.text(p, ".moment")).replaceAll(/\s/g, ""),
};

/** 画面の部品どうしが重ならず、外にも出ていないこと */
const crowded = (p, picks) =>
  p.evaluate((picks) => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) {
      out.push("横にはみ出す");
    }
    const all = picks
      .flatMap((s) => [...document.querySelectorAll(s)].map((e) => [s, e]))
      .filter(([, e]) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map(([s, e]) => [`${s}「${e.innerText.slice(0, 12)}」`, e.getBoundingClientRect(), e]);
    for (const [s, r] of all) {
      if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) {
        out.push(`${s} が画面の外 ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
      }
    }
    for (const [i, [a, p, x]] of all.entries()) {
      for (const [b, q, y] of all.slice(i + 1)) {
        const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
        const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        if (w > 1 && h > 1 && !x.contains(y) && !y.contains(x)) {
          out.push(`${a} と ${b} が重なる`);
        }
      }
    }
    return out;
  }, picks);

/** 開いたとき、落ちる途中、着いたあと、触れて読むとき */
async function fits(t, sizes) {
  const top = ["h1", ".moment", "nav button", "nav a"];
  for (const [w, h] of sizes) {
    const p = await t.open({ w, h, sky: "nagaoka", hour: 120, touch: w < 900 && h < 1000 });
    const check = async (what, picks) => {
      await t.shot(p, `size-${w}x${h}-${what}`);
      for (const s of await crowded(p, [...top, ...picks])) {
        t.fail(`${w}x${h} ${what}: ${s}`);
      }
    };
    await steps.at(p, 0.5);
    await check("空", [".gauge p", ".skip"]);
    await steps.rest(p);
    await check("地上", [".card h2", ".card p", ".card button"]);
    // 結晶が、手紙にも操作にもかからない
    const clear = await p.evaluate(() => {
      const c = document.querySelector(".handle").getBoundingClientRect();
      const r = (c.width / 2.1) * 0.9;
      const [x, y] = [c.left + c.width / 2, c.top + c.height / 2];
      return [...document.querySelectorAll(".card h2, .card p, .card button")]
        .filter((e) => {
          const b = e.getBoundingClientRect();
          const dx = Math.max(b.left - x, 0, x - b.right);
          const dy = Math.max(b.top - y, 0, y - b.bottom);
          return Math.hypot(dx, dy) < r;
        })
        .map((e) => e.innerText);
    });
    if (clear.length) {
      t.fail(`${w}x${h} 結晶が文字にかかる: ${clear}`);
    }
    await p.locator(".handle").focus();
    for (let i = 0; i < 4; i++) {
      await p.keyboard.press("ArrowDown");
    }
    await p.waitForTimeout(500);
    await check("読む", [".card h2", ".card p", ".card button"]);
    await p.close();
  }
}

const y = (p) => p.evaluate(() => scrollY);
/** いつ押しても変わらない部分: 題と、落ちかたと形の文 */
const storyOf = async (p) =>
  (await p.locator(".card h2, .card > p:not(.touch)").allInnerTexts()).join("").replaceAll(/[\u200B\u2060]/g, "");
/** 文の中の高度 */
const metres = (text) => Number(/([\d,]+)m/.exec(text)?.[1].replaceAll(",", ""));
const atEnd = (p) => p.evaluate(() => scrollY >= document.documentElement.scrollHeight - innerHeight - 2);
const height = async (p) => Number((await steps.text(p, ".number b")).replaceAll(",", ""));

const walks = {
  async 初回の読み込み(t) {
    const p = await t.open({ mock: { delay: 3000 }, motion: true, raw: true });
    await p.getByText(ja.loading.message).waitFor();
    await t.shot(p, "asking");
    await steps.ready(p);
    ok((await steps.text(p, ".where")).includes(above("東京")), "場所の名");
    await t.shot(p, "opened");
  },
  async 触れずに見ていると地上に着く(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 390, h: 640 });
    const began = await height(p);
    await p.waitForTimeout(6000);
    const early = began - (await height(p));
    ok(early > 200, `はじめの 6 秒で ${early}m しか落ちない`);
    await p.waitForFunction(() => document.querySelector("main.landed"), null, { timeout: 110_000 });
    await p.waitForTimeout(2500);
    // ページは、人が触れたときに、見えている場面へ追いつく
    await p.evaluate(() => dispatchEvent(new Event("touchstart")));
    await p.waitForTimeout(300);
    ok(await atEnd(p), "着いたのに、ページが終わりにない");
    ok(await p.locator("main.landed").count(), "触れたら、着いた場面から離れた");
  },
  async 早送りを指で止める(t) {
    const p = await t.open({ motion: true, sky: "singapore", w: 390, h: 844, touch: true });
    const { x, y, width, height: tall } = await p.locator(".skip").boundingBox();
    const press = () => p.touchscreen.tap(x + width / 2, y + tall / 2);
    await press();
    await p.locator(".skip", { hasText: ja.falling.stop }).waitFor();
    await p.waitForTimeout(1200);
    await press();
    await p.locator(".skip", { hasText: ja.falling.finish }).waitFor();
    const at = await height(p);
    await p.waitForTimeout(1500);
    ok(at - (await height(p)) < 60, "「止める」を押しても、落ちつづけている");
  },
  async 触れたあとはゆっくり落ちつづける(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 390, h: 640 });
    await p.mouse.move(200, 100);
    await p.mouse.wheel(0, 300);
    await p.waitForTimeout(3000);
    const from = [await height(p), await p.evaluate(() => performance.now())];
    await p.waitForTimeout(8000);
    const speed = (from[0] - (await height(p))) / (((await p.evaluate(() => performance.now())) - from[1]) / 1000);
    t.note(`${speed.toFixed(2)}m/s`);
    ok(speed > 3 && speed < 6.5, `秒速 4.8m ではない ${speed}`);
  },
  async 手を離すとすべてが同時に静まる(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 800, h: 560 });
    await p.mouse.move(400, 100);
    for (let i = 0; i < 10; i++) {
      await p.mouse.wheel(0, 220);
      await p.waitForTimeout(40);
    }
    await p.waitForTimeout(1500);
    const a = await height(p);
    await p.waitForTimeout(2000);
    const fell = a - (await height(p));
    t.note(`${fell}m`);
    ok(fell >= 0 && fell < 20, `まだ速い ${fell}`);
  },
  async 描く回数が増えつづけない(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 700, h: 500, init: counted });
    await p.mouse.move(400, 100);
    for (let i = 0; i < 40; i++) {
      await p.mouse.wheel(0, 30);
      await p.waitForTimeout(30);
    }
    // 画面の一回の更新につき、描くのは一回だけ
    const per = await p.evaluate(async () => {
      const from = window.frames_;
      let n = 0;
      for (; n < 12; n++) {
        await new Promise((ok) => {
          requestAnimationFrame(ok);
        });
      }
      return (window.frames_ - from - n) / n;
    });
    t.note(per);
    ok(per < 1.5, `一回の更新で ${per} 回描いている`);
  },
  async 着地の途中で止めても静かに着く(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", hour: 120, w: 1000, h: 640 });
    await steps.at(p, 1);
    await p.mouse.move(900, 100);
    await p.mouse.wheel(0, 260);
    await p.waitForFunction(() => scrollY >= document.documentElement.scrollHeight - innerHeight - 2, null, {
      timeout: 40_000,
    });
  },
  async 読む(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await steps.rest(p);
    eq(await steps.text(p, ".touch"), ja.letter.hint, "触れかたの説明");
    const b = await p.locator(".handle").boundingBox();
    const c = [b.x + b.width / 2, b.y + b.height / 2];
    await p.mouse.move(c[0] + 8, c[1]);
    await steps.reading(p);
    const inner = metres(await steps.text(p, ".touch"));
    await p.mouse.move(c[0] + 52, c[1] + 14);
    await p.waitForTimeout(400);
    await t.shot(p, "reading");
    ok(inner > metres(await steps.text(p, ".touch")), "内側ほど高いはず");
    await p.mouse.move(c[0], c[1] - b.height);
    await steps.reading(p, false);
  },
  async 指で読む(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120, w: 390, h: 664, touch: true });
    await steps.rest(p);
    const b = await p.locator(".handle").boundingBox();
    await p.touchscreen.tap(b.x + b.width / 2 + 6, b.y + b.height / 2);
    await steps.reading(p);
    await t.shot(p, "touch-reading");
    await p.waitForTimeout(1500);
    // 指を離しても、ほかの所に触れるまでは残る
    await steps.reading(p);
    await p.touchscreen.tap(10, b.y + b.height / 2);
    await steps.reading(p, false);
  },
  async いろいろな土地(t) {
    for (const [n, lat, lon] of [
      ["南極のとても長い名前の観測小屋の前", -77.85, 166.67],
      ["昼の来ない町", 78.2, 15.6],
      ["ニューカッスル・アポン・タイン", 54.97, -1.61],
    ]) {
      const p = await t.open({ sky: "sapporo", w: 390, h: 844, store: { name: n, lat, lon, tz: "Pacific/Auckland" } });
      await steps.at(p, 0.6);
      for (const s of await crowded(p, [".where", "nav button", "nav a", ".gauge p"])) {
        t.fail(`${n}: ${s}`);
      }
      await t.shot(p, `land-${lat}`);
      await p.close();
    }
  },
  async 保存した結晶(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120, motion: true });
    await p.locator("nav a").click();
    await p.getByRole("heading", { name: ja.box.empty[0] }).waitFor();
    await t.shot(p, "box-empty");
    // 戻ると、見ていた日時に戻る
    const when = async () => (await steps.when(p)).replace("2026年", "");
    await p.getByRole("link", { name: ja.box.back }).click();
    await steps.ready(p);
    ok((await when()).includes("12月30日"), `見ていた日時に戻らない ${await when()}`);
    const letter = await storyOf(p);
    await steps.at(p, 2);
    const b = p.locator(".acts .capsule").first();
    await b.click();
    await p.getByRole("link", { name: boxWith("1") }).waitFor();
    eq(await b.getAttribute("aria-pressed"), "true", "収めた印");
    // 写しは飛び終えたら消える。描画の遅い機械では、終わりの知らせも遅れる
    await p.locator(".flight").waitFor({ state: "detached", timeout: 8000 });
    await t.shot(p, "kept");
    await b.click();
    await p.getByRole("button", { name: ja.notice.undo }).click();
    await p.getByRole("link", { name: boxWith("1") }).waitFor();
    await p.locator("nav a").click();
    const one = p.locator("li a");
    await one.first().waitFor();
    eq(await one.count(), 1, "標本の数");
    await p.waitForTimeout(900);
    await t.shot(p, "box-one");
    await p.getByRole("link", { name: ja.box.back }).click();
    await steps.ready(p);
    await p.waitForTimeout(500);
    ok(await atEnd(p), "地上から開いたのに、上空へ戻った");
    await p.locator("nav a").click();
    await one.first().waitFor();
    await one.click();
    await steps.ready(p);
    eq(await storyOf(p), letter, "標本の手紙が違う");
    eq(await p.getByText(ja.status.received).count(), 0, "自分の標本を、届いた空と言っている");
    await steps.at(p, 2);
    eq(await p.locator(".acts .capsule").first().getAttribute("aria-pressed"), "true", "開いた標本が収めた印でない");
    await p.getByRole("button", { name: ja.letter.home }).click();
    await steps.ready(p);
    ok((await steps.text(p, ".where")).includes(above("東京")), "いまいる場所へ戻らない");
  },
  async 結晶をたくさん保存する(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await steps.at(p, 2);
    await p.locator(".acts .capsule").first().click();
    await p.getByRole("link", { name: boxWith("1") }).waitFor();
    await p.evaluate(
      () =>
        new Promise((done) => {
          const r = indexedDB.open("snows-arrives", 1);
          r.onsuccess = () => {
            const s = r.result.transaction("specimens", "readwrite").objectStore("specimens");
            const g = s.getAll();
            g.onsuccess = () => {
              for (let i = 0; i < 200; i++) {
                s.put({
                  ...g.result[0],
                  id: `x${i}`,
                  saved: i,
                  name: i % 7 ? `土地${i}` : "とても長い名前のついた遠い町の外れの観測小屋",
                });
              }
              s.transaction.oncomplete = done;
            };
          };
        }),
    );
    const t0 = Date.now();
    await p.locator("nav a").click();
    await p.locator("li").nth(200).waitFor();
    t.note(`${Date.now() - t0}ms`);
    ok(Date.now() - t0 < 4000, "200件で開くのが遅い");
    await p.waitForTimeout(500);
    await t.shot(p, "box-many");
  },
  async 送る(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120, permissions: ["clipboard-read", "clipboard-write"] });
    const letter = await storyOf(p);
    await steps.at(p, 2);
    await p.getByRole("button", { name: ja.tools.send }).click();
    await p.getByRole("button", { name: ja.tools.copied }).waitFor();
    await t.shot(p, "copied");
    const url = await p.evaluate(() => navigator.clipboard.readText());
    const q = await t.open({ url, mock: { status: 500 } });
    eq(await storyOf(q), letter, "届いた空の手紙が違う");
    ok((await steps.text(q, ".moment")).includes(ja.status.received), "届いた空の印");
    await t.shot(q, "received");
    const broken = await t.open({ url: url.slice(0, -6), raw: true });
    await broken.getByText(ja.notice.brokenLinkAtOpen).waitFor();
  },
  async いまいる場所へ戻る(t) {
    const from = await t.open({ sky: "nagaoka", hour: 120, permissions: ["clipboard-read", "clipboard-write"] });
    await steps.at(from, 2);
    await from.getByRole("button", { name: ja.tools.send }).click();
    await from.getByRole("button", { name: ja.tools.copied }).waitFor();
    const url = await from.evaluate(() => navigator.clipboard.readText());
    // 前に選んだ場所を覚えていても、許されれば本当にいまいる場所へ行く
    const p = await t.open({ permissions: ["geolocation"], geolocation: { latitude: 35.1709, longitude: 136.8815 } });
    await p.evaluate(() =>
      localStorage.setItem("place", JSON.stringify({ name: "札幌", lat: 43.06, lon: 141.35, tz: "Asia/Tokyo" })),
    );
    await p.goto(url);
    await p.reload();
    await steps.ready(p);
    await steps.at(p, 2);
    await p.getByRole("button", { name: ja.letter.home }).click();
    await p.getByRole("heading", { name: like(above(ja.places.near)) }).waitFor();
    // 断られたら、わけを伝えて、時間帯からの推定だと示す
    const q = await t.open({ url });
    await steps.at(q, 2);
    await q.getByRole("button", { name: ja.letter.home }).click();
    await q.getByText(ja.places.locateDenied).waitFor();
    await steps.ready(q);
    const where = await steps.text(q, ".where");
    ok(where.includes(above("東京")), `推定の街へ行かない ${where}`);
    await t.shot(q, "home-denied");
  },
  async 写せないとき(t) {
    const p = await t.open({
      sky: "nagaoka",
      init: () => {
        Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) } });
        // 古い写しかたも使えない
        Document.prototype.execCommand = () => false;
      },
    });
    await steps.at(p, 2);
    await p.getByRole("button", { name: ja.tools.send }).click();
    ok((await p.locator(".toast input").inputValue()).includes("#s="), "リンクが出ない");
    await t.shot(p, "no-clipboard");
    await p.locator(".toast button").click();
    eq(await p.locator(".toast").count(), 0, "閉じない");
  },
  async 場所を選ぶ(t) {
    const p = await t.open({});
    await p.locator(".where").click();
    await p.waitForTimeout(500);
    const inside = await p.evaluate(() => {
      const d = document.querySelector("dialog[open]");
      const r = d.getBoundingClientRect();
      return [...d.querySelectorAll("input, button, p, h2, h3, label")].every((e) => {
        const b = e.getBoundingClientRect();
        return b.left >= r.left && b.right <= r.right;
      });
    });
    ok(inside, "選ぶ面から部品がはみ出す");
    const box = p.getByLabel(ja.places.search);
    await box.fill("さっぽろ");
    await p.waitForTimeout(500);
    await box.fill("zzzzqq");
    await p.getByText(ja.places.notFound).waitFor();
    await box.fill("札幌");
    await p.getByRole("button", { name: /^札幌/ }).first().waitFor();
    await t.shot(p, "places-found");
    await box.press("Enter");
    await steps.ready(p);
    ok((await steps.text(p, ".where")).includes(above("札幌")), "札幌にならない");
    await p.locator(".where").click();
    await box.fill("43.43, 142.65");
    await p.locator("dialog li button").first().click();
    await steps.ready(p);
    ok(t.asked.at(-1).includes("latitude=43.43"), "緯度経度で尋ねていない");
    await p.reload();
    await steps.ready(p);
    ok(!/東京/.test(await steps.text(p, ".where")), "場所を覚えていない");
  },
  async 変な入力(t) {
    const p = await t.open({});
    await p.locator(".where").click();
    const box = p.getByLabel(ja.places.search);
    for (const s of ["999, 999", "<img src=x onerror=alert(1)>", "🎿".repeat(300), "  ", "-91,0", "'; drop", "0,0"]) {
      await box.fill(s);
      await p.waitForTimeout(150);
    }
    await box.press("Enter");
    await steps.ready(p);
    ok(t.asked.at(-1).includes("latitude=0&longitude=0"), "0,0");
  },
  async 位置を断る(t) {
    const p = await t.open({});
    await p.locator(".where").click();
    await p.getByRole("button", { name: ja.places.locate }).click();
    await p.getByText(ja.places.locateDenied).waitFor();
    await t.shot(p, "geo-denied");
    const q = await t.open({ permissions: ["geolocation"], geolocation: { latitude: 45.41234, longitude: 141.67891 } });
    eq(t.asked.at(-1).includes("latitude=45.41"), false, "許可なしに位置を使った");
    await q.locator(".where").click();
    await q.getByRole("button", { name: ja.places.locate }).click();
    // 名は、人に送っても意味の通る「町の名＋付近」か、緯度と経度になる
    await q.getByRole("heading", { name: like(above(ja.places.near), "北緯45.4") }).waitFor();
    for (let i = 0; i < 50 && !t.asked.at(-1).includes("latitude=45.41"); i++) {
      await q.waitForTimeout(100);
    }
    ok(t.asked.at(-1).includes("latitude=45.41&longitude=141.68"), "丸めた位置で尋ねていない");
    const n = await t.open({ permissions: ["geolocation"], geolocation: { latitude: 35.1709, longitude: 136.8815 } });
    await n.locator(".where").click();
    await n.getByRole("button", { name: ja.places.locate }).click();
    const nagoya = /名古屋.*付近/;
    await n.getByRole("heading", { name: nagoya }).waitFor();
    await steps.ready(n);
    await n.waitForTimeout(500);
    await t.shot(n, "located");
  },
  async 日付を選ぶ(t) {
    const p = await t.open({});
    await p.locator(".time").click();
    ok(!/\d年/.test(await p.locator(".week .hour p").innerText()), "今年の空に年が付いている");
    await p.locator("#sky-date").fill("2024-01-20");
    await p.waitForTimeout(1500);
    ok(
      t.asked.at(-1).includes("historical-forecast-api") && t.asked.at(-1).includes("start_date=2024-01-19"),
      `過去の空を尋ねていない ${t.asked.at(-1)}`,
    );
    await steps.ready(p);
    // 選んだ日の 0 時台から始まり、今年でなければ年も出る
    const day = await steps.when(p);
    ok(day.startsWith("2024年1月20日"), `選んだ日ではない ${day}`);
    await p.locator(".time").click();
    await p.waitForTimeout(500);
    ok((await p.locator(".week .hour p").innerText()).includes("2024年"), "過去の空に年がない");
    await t.shot(p, "past-date");
    await p.getByRole("button", { name: ja.places.dateReset }).click();
    await p.waitForFunction(() => !document.querySelector(".moment")?.innerText.includes("2024"));
    await steps.ready(p);
    // NOW は東京の 12 月 26 日 8 時台。雪がなくても、本当のいまを開く
    const now = await steps.when(p);
    ok(now.includes("12月26日") && now.includes("午前8時"), `いまに戻らない ${now}`);
  },
  async 時差が半端な土地(t) {
    const store = { name: "カトマンズ", lat: 27.7, lon: 85.32, tz: "Asia/Kathmandu" };
    const p = await t.open({ store, sky: "nagaoka" });
    const when = await steps.when(p);
    ok(/時45分/.test(when), `分がない ${when}`);
    await p.locator(".time").click();
    await p.locator("#sky-date").fill("2024-01-20");
    await p.waitForFunction(() =>
      document.querySelector(".moment")?.innerText.replaceAll(/\s/g, "").includes("2024年1月20日"),
    );
    await t.shot(p, "nepal");
  },
  async 届いた空から日付を選ぶ(t) {
    const from = await t.open({
      store: { name: "札幌", lat: 43.06, lon: 141.35, tz: "Asia/Tokyo" },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await steps.at(from, 2);
    await from.getByRole("button", { name: ja.tools.send }).click();
    await from.getByRole("button", { name: ja.tools.copied }).waitFor();
    const url = await from.evaluate(() => navigator.clipboard.readText());
    const p = await t.open({ url });
    await p.locator(".time").click();
    await p.locator("#sky-date").fill("2024-01-20");
    await p.waitForFunction(() =>
      document.querySelector(".moment")?.innerText.replaceAll(/\s/g, "").includes("2024年1月20日"),
    );
    ok((await steps.text(p, ".where")).includes(above("札幌")), "届いた空の場所ではなくなった");
    ok(t.asked.at(-1).includes("latitude=43.06"), `札幌で尋ねていない ${t.asked.at(-1)}`);
    await p.waitForFunction((s) => !document.querySelector(".moment").innerText.includes(s), ja.status.received);
  },
  async 待つあいだの題(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await steps.at(p, 0.4);
    await p.unroute(/open-meteo\.com/);
    await p.route(/open-meteo\.com/, () => undefined);
    await p.locator(".where").click();
    await p.getByLabel(ja.places.search).fill("札幌");
    await p.getByRole("button", { name: /^札幌/ }).first().click();
    await p.waitForFunction((want) => document.title === want, above("札幌"));
    t.note(await p.title());
  },
  async 保存した結晶を開けない(t) {
    const p = await t.open({
      url: `${base}box`,
      raw: true,
      init: () => {
        const open = indexedDB.open.bind(indexedDB);
        window.heal_ = () => (indexedDB.open = open);
        indexedDB.open = () => {
          throw new Error("no");
        };
      },
    });
    await p.getByText(ja.box.failed).waitFor();
    eq(await p.getByRole("heading", { name: ja.box.empty[0] }).count(), 0, "読めないのに、ないと言っている");
    await t.shot(p, "box-failed");
    await p.evaluate(() => window.heal_());
    await p.getByRole("button", { name: ja.failed.retry }).click();
    await p.getByRole("heading", { name: ja.box.empty[0] }).waitFor();
  },
  async 音(t) {
    const p = await t.open({ sky: "nagaoka" });
    await p.getByRole("button", { name: ja.tools.soundOn }).click();
    await p.getByRole("button", { name: ja.tools.soundOff }).waitFor();
    await steps.at(p, 0.4);
    await p.getByRole("button", { name: ja.tools.soundOff }).click();
    await p.getByRole("button", { name: ja.tools.soundOn }).waitFor();
  },
  async 空が届かない(t) {
    const p = await t.open({ mock: { status: 500 }, raw: true });
    await p.getByRole("heading", { name: ja.failed.title }).waitFor({ timeout: 20_000 });
    await p.waitForTimeout(400);
    await t.shot(p, "failed");
    await p.locator(".failed .shelf button").first().click();
    await steps.ready(p);
    ok(!(await steps.text(p, ".moment")).includes(ja.status.received), "入っている空なのに、共有されたと言っている");
    const m = await t.open({ mock: { status: 500 }, raw: true, w: 390, h: 844, touch: true });
    await m.getByRole("heading", { name: ja.failed.title }).waitFor({ timeout: 20_000 });
    await t.shot(m, "failed-mobile");
  },
  async 壊れた返事(t) {
    for (const body of ["", "{}", "[1,2", '{"hourly":{"time":[]}}', '{"hourly":{"time":[1766620800,1766624400]}}']) {
      const p = await t.open({ mock: { body }, raw: true, w: 700, h: 500 });
      await p.getByRole("heading", { name: ja.failed.title }).waitFor({ timeout: 20_000 });
      await p.close();
    }
  },
  async 前の空を出す(t) {
    const p = await t.open({});
    await p.unroute(/open-meteo\.com/);
    await p.route(/open-meteo\.com/, (r) => r.abort());
    await p.clock.setSystemTime(NOW + 3 * 3600e3);
    await p.reload();
    await p.getByText(ja.status.stale).waitFor({ timeout: 20_000 });
    await steps.ready(p);
  },
  async 描画機能なし(t) {
    const p = await t.open({
      sky: "nagaoka",
      hour: 120,
      init: () => {
        const g = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (k, ...a) {
          return k === "webgl2" ? null : g.call(this, k, ...a);
        };
      },
    });
    await steps.at(p, 0.6);
    await t.shot(p, "nogl-sky");
    await steps.at(p, 2);
    await t.shot(p, "nogl-land");
  },
  async 描画の途絶(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await steps.at(p, 0.6);
    await p.evaluate(() => {
      const c = document.querySelector("canvas.view");
      const x = c.getContext("webgl2").getExtension("WEBGL_lose_context");
      // 失ったという知らせが届く前には、戻せない
      c.addEventListener("webglcontextlost", () => setTimeout(() => x.restoreContext(), 800), { once: true });
      x.loseContext();
    });
    await p.waitForTimeout(2500);
    await steps.ready(p);
    await p.waitForTimeout(1000);
    await t.shot(p, "restored");
  },
  async キーボード(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    const names = [];
    for (let i = 0; i < 11; i++) {
      await p.keyboard.press("Tab");
      names.push(
        await p.evaluate(() => {
          const e = document.activeElement;
          return e === document.body ? "" : e.getAttribute("aria-label") || e.innerText;
        }),
      );
    }
    for (const want of [
      ja.header.headingLabel,
      ja.header.momentLabel,
      ja.tools.soundOn,
      ja.tools.box,
      ja.reading.label,
      ja.tools.keep,
      ja.tools.send,
      ja.letter.another,
    ]) {
      ok(
        names.some((n) => like(want).test(n)),
        `Tab で届かない: ${want} / ${names}`,
      );
    }
    await p.locator(".time").focus();
    await p.keyboard.press("Enter");
    await p.locator("dialog[open]").waitFor();
    await p.locator(".strip input").focus();
    const before = await steps.text(p, ".week .hour p");
    await p.keyboard.press("ArrowRight");
    ok(before !== (await steps.text(p, ".week .hour p")), "矢印で時刻が動かない");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
    eq(await p.locator("dialog[open]").count(), 0, "Esc で閉じない");
    ok(await p.evaluate(() => document.activeElement.classList.contains("time")), "焦点が戻らない");
    await steps.ready(p);
    await steps.at(p, 2);
    await p.locator(".handle").focus();
    const said = () => p.locator(".handle").getAttribute("aria-valuetext");
    await p.keyboard.press("ArrowDown");
    const a = await said();
    await p.keyboard.press("ArrowDown");
    ok(a !== (await said()), "矢印で高さをたどれない");
    await p.evaluate(() => document.activeElement.blur());
    await steps.at(p, 0);
    await p.keyboard.press("PageDown");
    await p.waitForFunction(() => scrollY > 100, null, { timeout: 5000 });
  },
  async 読み上げの検査(t) {
    for (const hour of [120, 184]) {
      const p = await t.open({ dark: hour === 184, sky: "nagaoka", hour });
      const run = async (what) => {
        await p.evaluate(axe);
        const bad = await p.evaluate(async () =>
          (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map(
            (v) => `${v.id}: ${v.nodes.map((n) => n.target + " " + (n.any[0]?.message ?? "")).join(" | ")}`,
          ),
        );
        eq(bad, [], `axe ${hour} ${what}`);
      };
      await steps.at(p, 0.5);
      await run("空");
      await steps.at(p, 2);
      await run("地上");
      await p.locator(".acts .capsule").first().click();
      await p.getByRole("link", { name: boxWith("1") }).waitFor();
      await p.locator(".where").click();
      await p.waitForTimeout(500);
      await t.shot(p, `places-${hour}`);
      await run("場所");
      await p.keyboard.press("Escape");
      await p.waitForTimeout(200);
      await p.locator("nav a").click();
      await p.locator("li").waitFor();
      await run("保存した結晶");
    }
  },
  縦長の大きさ: (t) =>
    fits(t, [
      [320, 568],
      [375, 553],
      [375, 667],
      [430, 932],
    ]),
  縦長の板: (t) =>
    fits(t, [
      [768, 1024],
      [820, 1180],
    ]),
  横長の大きさ: (t) =>
    fits(t, [
      [667, 375],
      [844, 390],
      [932, 430],
    ]),
  小さい窓: (t) =>
    fits(t, [
      [700, 560],
      [900, 520],
      [1024, 640],
    ]),
  広い大きさ: (t) =>
    fits(t, [
      [1440, 900],
      [2560, 1440],
    ]),
  async 動きを減らす設定では完全に止まる(t) {
    const p = await t.open({ sky: "nagaoka", init: counted });
    await steps.at(p, 0.4);
    const count = () => p.evaluate(() => window.frames_);
    for (let i = 0, was = -1; i < 12 && was !== (was = await count()); i++) {
      await p.waitForTimeout(1000);
    }
    const [a, b] = [await count(), await y(p)];
    await p.waitForTimeout(1500);
    eq([await count(), await y(p)], [a, b], "止まらない");
    await p.mouse.move(400, 100);
    await p.mouse.wheel(0, 300);
    await p.waitForTimeout(300);
    ok((await count()) > a, "触れても動き出さない");
  },
  async 隠れているあいだも落ちる(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 700, h: 500, init: counted });
    await steps.at(p, 0.2, 1500);
    const hide = (v) =>
      p.evaluate((v) => {
        Object.defineProperty(document, "hidden", { value: v, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, v);
    // 結晶がスクロールに追いついてから測る
    let from = await height(p);
    for (let was = Infinity; Math.abs(was - from) > 2;) {
      await p.waitForTimeout(500);
      [was, from] = [from, await height(p)];
    }
    await hide(true);
    await p.waitForTimeout(300);
    const a = await p.evaluate(() => window.frames_);
    await p.waitForTimeout(700);
    eq(await p.evaluate(() => window.frames_), a, "隠れても描いている");
    await p.clock.fastForward(600_000);
    await p.waitForTimeout(1300);
    const title = await p.title();
    t.note(title);
    ok(like(ja.falling.tab).test(title), `題が落ちない ${title}`);
    await hide(false);
    await p.waitForTimeout(500);
    const fell = from - (await height(p));
    t.note(`10分で ${fell}m`);
    // 秒速 4.8m。10 分あれば、落下の終わりまで届く
    ok(fell > 1500, `10分で落ちた高さ ${fell}`);
  },
  async 記憶量(t) {
    const p = await t.open({ w: 600, h: 500, sky: "nagaoka" });
    const cdp = await p.context().newCDPSession(p);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6;
    };
    await p.locator(".time").click();
    const turn = async (n) => {
      for (let i = 0; i < n; i++) {
        await p.locator(".strip input").fill(String((i * 7) % 24));
        await p.waitForTimeout(260);
      }
    };
    await turn(12);
    const a = await heap();
    await turn(50);
    const b = await heap();
    t.note(`${a.toFixed(1)}MB → ${b.toFixed(1)}MB`);
    ok(b - a < 6, `増え続ける ${a} → ${b}`);
  },
  async 連打(t) {
    const p = await t.open({ motion: true, w: 900, h: 600, sky: "nagaoka" });
    await p.evaluate(
      async (skip) => {
        for (let i = 0; i < 80; i++) {
          const all = [
            ...document.querySelectorAll(
              "main button:not(:disabled), dialog[open] button:not(:disabled), .toast button",
            ),
          ].filter((b) => !skip.some((s) => b.innerText.includes(s)));
          all[(i * 7) % all.length]?.click();
          const r = document.querySelector(".strip input");
          if (r && i % 3 === 0) {
            r.value = (i * 7) % 24;
            r.dispatchEvent(new Event("input", { bubbles: true }));
          }
          scrollTo(0, (i * 997) % 6000);
          await new Promise((r) => {
            setTimeout(r, 25);
          });
        }
        document.querySelectorAll("dialog[open]").forEach((d) => d.close());
      },
      [ja.places.locate, ja.tools.send],
    );
    await steps.ready(p);
    await p.waitForTimeout(800);
    await t.shot(p, "after-mash");
  },
  async 通信なしで開く(t) {
    const p = await t.open({ worker: true });
    await p.waitForTimeout(8500);
    await p.context().setOffline(true);
    await p.unroute(/open-meteo\.com/);
    server.closeAllConnections();
    await p.clock.setSystemTime(NOW + 5 * 3600e3);
    t.quiet = true;
    await p.reload();
    await p.getByText(ja.status.stale).waitFor({ timeout: 20_000 });
    await steps.ready(p);
    await steps.at(p, 0.6);
    await t.shot(p, "offline");
    const faces = await p.evaluate(() => [...document.fonts].map((f) => f.status));
    ok(faces.filter((x) => x === "loaded").length >= 2 && !faces.includes("error"), "書体が控えられていない");
    await p.locator("nav a").click();
    await p.getByRole("heading", { name: ja.box.empty[0] }).waitFor();
  },
  async 雪のない空(t) {
    const p = await t.open({ sky: "tokyo", hour: 60 });
    ok((await storyOf(p)).replaceAll("\n", "").includes(ja.letter.title.none.replace("\n", "")), "雪のない時刻の文");
    eq(await p.locator(".shelf button").count(), 3, "見本の数");
    eq(await p.locator(".acts").count(), 0, "ないものを収めようとしている");
    await steps.at(p, 2);
    await t.shot(p, "none-land");
    await p.locator(".onward button").first().click();
    await p.waitForTimeout(500);
  },
  async 雨と途中で消える雪(t) {
    for (const [sky, hour, ending] of [
      ["nagaoka", 4, "rain"],
      ["nagaoka", 132, "gone"],
    ]) {
      const p = await t.open({ sky, hour });
      ok((await storyOf(p)).includes(ja.letter.title[ending]), ending);
      for (const f of [0.4, 0.9, 2]) {
        await steps.at(p, f);
        const left = await p.evaluate(() => document.querySelector(".gauge")?.innerText ?? "");
        ok(!like(ja.falling.remaining).test(left), `雪では着かないのに、着くまでの時間を言う ${left}`);
        await t.shot(p, `${ending}-${f}`);
      }
      // 消えたあとも、いちばん大きかったときの結晶に触れて読める
      await steps.rest(p);
      const c = await p.locator(".handle").boundingBox();
      await p.mouse.move(c.x + c.width / 2 - 40, c.y + c.height / 2);
      await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 4 });
      await steps.reading(p);
      await p.close();
    }
  },
  async 印刷(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await p.evaluate(() => dispatchEvent(new Event("beforeprint")));
    await p.locator(".paper img").waitFor({ state: "attached" });
    await p.emulateMedia({ media: "print" });
    await p.setViewportSize({ width: 703, height: 468 });
    await t.shot(p, "print");
    const pdf = (await p.pdf({ preferCSSPageSize: true })).toString("latin1");
    eq(pdf.match(/\/Type\s*\/Page\b/g)?.length, 1, "一枚に収まらない");
  },
};

const want = process.argv.slice(2);
const names = Object.keys(walks).filter((n) => want.length === 0 || want.some((w) => n.includes(w)));
let bad = 0;
const run = async (name) => {
  const began = Date.now();
  const contexts = [];
  const faults = [];
  const notes = [];
  const t = {
    asked: [],
    quiet: false,
    fail: (s) => faults.push(s),
    note: (s) => notes.push(s),
    shot: (p, n) => p.screenshot({ path: path.join(shots, `${n}.png`) }),
    async open(o) {
      const c = await browser.newContext({
        viewport: { width: o.w ?? 1000, height: o.h ?? 640 },
        deviceScaleFactor: 1,
        timezoneId: "Asia/Tokyo",
        locale: "ja-JP",
        colorScheme: o.dark ? "dark" : "light",
        reducedMotion: o.motion ? "no-preference" : "reduce",
        hasTouch: !!o.touch,
        isMobile: !!o.touch,
        serviceWorkers: o.worker ? "allow" : "block",
        permissions: o.permissions ?? [],
        geolocation: o.geolocation,
      });
      contexts.push(c);
      const p = await c.newPage();
      p.setDefaultTimeout(15_000);
      await p.clock.install({ time: NOW });
      await p.clock.resume();
      if (o.init) {
        await p.addInitScript(o.init);
      }
      if (o.store) {
        await p.addInitScript((v) => localStorage.setItem("place", JSON.stringify(v)), o.store);
      }
      p.on("console", (m) => {
        const s = m.text();
        const expected =
          /GPU stall|GL Driver|Service Worker registration blocked|CONTEXT_LOST|context lost/i.test(s) ||
          ((o.mock || t.quiet || name === "前の空を出す") && /Failed to load resource|ERR_|CORS/.test(s));
        if (["error", "warning"].includes(m.type()) && !expected) {
          faults.push(`コンソール: ${s.slice(0, 200)}`);
        }
      });
      p.on("pageerror", (e) => faults.push(`例外: ${e.message}`));
      p.on("request", (r) => /open-meteo\.com/.test(r.url()) && t.asked.push(r.url()));
      await mockSky(p, o.sky, o.mock);
      await p.goto(o.url ?? base);
      if (o.hour !== undefined) {
        await steps.ready(p);
        await steps.hour(p, o.hour);
      }
      if (!o.raw) {
        await steps.ready(p);
      }
      return p;
    },
  };
  try {
    await walks[name](t);
  } catch (error) {
    faults.push(error.message.split("\n").slice(0, 4).join(" "));
    await contexts
      .at(-1)
      ?.pages()[0]
      ?.screenshot({ path: path.join(shots, `FAIL-${name}.png`) })
      .catch(() => undefined);
  }
  await Promise.all(contexts.map((c) => c.close()));
  if (faults.length) {
    bad++;
  }
  console.log(`${faults.length ? "✗" : "✓"} ${name} ${((Date.now() - began) / 1000).toFixed(1)}s ${notes.join(" ")}`);
  for (const f of new Set(faults)) {
    console.log(`    ${f}`);
  }
};
const queue = [...names];
await Promise.all(
  Array.from({ length: Number(process.env.LANES ?? 4) }, async () => {
    for (let n = queue.shift(); n; n = queue.shift()) {
      await run(n);
    }
  }),
);
await browser.close();
server.close();
console.log(bad ? `${bad} 件に問題` : `${names.length} 件すべて通過`);
process.exit(bad ? 1 : 0);
