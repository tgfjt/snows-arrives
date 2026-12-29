// 本物のブラウザーで全機能・全状態を歩き、期待と違えば失敗にする。画面は shots/ に残す。
//   pnpm run build && node tests/walk.mjs [名前の一部 ...]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { NOW, START, mockSky } from "./fixture.mjs";
import { faults as overlaps, measure, torn } from "./overlap.mjs";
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
const above = (place) => ja.header.title.replace("{place}", place);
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
  /** 結晶が育って落ちはじめたか、雪のない空の文が出たところ */
  ready: (p) =>
    p.waitForFunction(
      () =>
        document.querySelector(".hold:not(:disabled)") ||
        (document.querySelector(".end")?.checkVisibility({ visibilityProperty: true }) &&
          !document.querySelector(".end button:disabled")),
      null,
      { timeout: 45_000 },
    ),
  // f: 0..1 は空の中、1..2 は着地
  at: async (p, f, wait = 900) => {
    await p.evaluate((f) => {
      const H = document.querySelector("canvas.view").clientHeight;
      const F = document.querySelector(".fall").offsetHeight - 2 * H;
      scrollTo({ top: f <= 1 ? F * f : F + H * (f - 1), behavior: "instant" });
    }, f);
    await p.waitForTimeout(wait);
  },
  /** 着いて、結末の画面が出そろうまで待つ */
  rest: async (p) => {
    await steps.at(p, 2, 300);
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".end")).opacity > 0.99);
    await p.waitForTimeout(400);
  },
  /** 画面の字。改行の位置を決めるための見えない印は除く */
  text: async (p, sel) => (await p.locator(sel).first().innerText()).replaceAll(/[\u200B\u2060]/g, ""),
  /** 題の下の日時。間隔のための空白は除く */
  when: async (p) => (await steps.text(p, ".time")).replaceAll(/\s/g, ""),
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

/** 字と、そのうしろに実際に描かれた色の明暗の比。4.5 に満たないものを返す（大きな字は 3） */
async function faint(p, picks) {
  const words = await p.evaluate((picks) => {
    const out = [];
    for (const e of picks.flatMap((s) => [...document.querySelectorAll(s)])) {
      if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
      for (const n of own) {
        const g = document.createRange();
        g.selectNodeContents(n);
        const { left, top, width, height } = g.getBoundingClientRect();
        const style = getComputedStyle(e);
        out.push({
          text: n.data.trim().slice(0, 12),
          size: Number.parseFloat(style.fontSize),
          color: style.color,
          left,
          top,
          width,
          height,
        });
      }
    }
    return out;
  }, picks);
  // 字だけを消した画面を撮り、うしろの色を読む
  const hide = await p.addStyleTag({ content: "main *, dialog * { color: transparent !important; }" });
  const bare = (await p.screenshot({ scale: "css" })).toString("base64");
  await hide.evaluate((e) => e.remove());
  return p.evaluate(
    async ([words, bare]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${bare}`;
      await img.decode();
      const c = document.createElement("canvas");
      [c.width, c.height] = [img.width, img.height];
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const lut = Array.from({ length: 256 }, (_, v) => (v <= 10 ? v / 3295 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      const light = (a) => 0.2126 * lut[a[0]] + 0.7152 * lut[a[1]] + 0.0722 * lut[a[2]];
      const out = [];
      for (const w of words) {
        const x = Math.max(0, Math.round(w.left));
        const y = Math.max(0, Math.round(w.top));
        const [wide, tall] = [
          Math.min(img.width - x, Math.round(w.width)),
          Math.min(img.height - y, Math.round(w.height)),
        ];
        if (wide < 2 || tall < 2) continue;
        const { data } = g.getImageData(x, y, wide, tall);
        const ink = light(w.color.match(/[\d.]+/g).map(Number));
        const all = [];
        for (let i = 0; i < data.length; i += 16) all.push(light(data.subarray(i, i + 3)));
        all.sort((a, b) => a - b);
        // 雪の粒ひとつではなく、字に近い側の 5% の所で測る
        const back = ink > 0.4 ? all[Math.floor(all.length * 0.95)] : all[Math.floor(all.length * 0.05)];
        const ratio = (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05);
        if (ratio < (w.size >= 24 ? 3 : 4.5)) out.push(`「${w.text}」の明暗の比が ${ratio.toFixed(2)}`);
      }
      return out;
    },
    [words, bare],
  );
}

const HEAD = [".where", ".time", ".sound", ".status"];
const LOW = [".say", ".facts", ".more a", ".number", ".hold"];
const END = [".end h2", ".two button", ".end .main", ".end .more a", ".seeking"];
const WORDS = [
  ".where span",
  ".time span",
  ".status",
  ".say",
  ".facts",
  ".more a",
  ".more button",
  ".number b",
  ".hold",
];
const ENDS = [".end h2", ".two button", ".end .main", ".end .main span", ".end .more a", ".seeking"];

/** 画面、操作、天気の場合を、この大きさですべて開き、重なり、はみ出し、読みにくさ、押しにくさを調べる */
async function fits(t, sizes) {
  for (const [w, h] of sizes) {
    const open = (o) => t.open({ w, h, touch: w < 900 && h < 1000, ...o });
    const check = async (p, what, picks, words) => {
      await t.shot(p, `size-${w}x${h}-${what}`);
      const small = await p.evaluate(() =>
        [...document.querySelectorAll("button, a")]
          .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          // 文の中のリンクは、行の高さのまま
          .filter((e) => !e.closest(".source") && e.getBoundingClientRect().height < 39.5)
          .map((e) => `「${e.innerText.slice(0, 12)}」が低すぎて押しにくい`),
      );
      for (const s of [...(await crowded(p, picks)), ...small, ...(await faint(p, words))]) {
        t.fail(`${w}x${h} ${what}: ${s}`);
      }
    };
    /** 結晶が、上下の字にもボタンにもかからない */
    const p = await open({ sky: "nagaoka", hour: 120 });
    for (const f of [0.02, 0.5, 0.97]) {
      await steps.at(p, f);
      await check(p, `落下${f}`, [...HEAD, ...LOW], WORDS);
    }
    await steps.at(p, 0.5);
    await p.locator(".row .hold").click();
    await p.waitForTimeout(500);
    await check(p, "止めた", [...HEAD, ...LOW], WORDS);
    await p.locator(".time").click();
    await p.waitForTimeout(900);
    await check(
      p,
      "日時の一覧",
      ["dialog h2", ".shut"],
      ["dialog h2", "dialog b", "dialog span", "dialog .day", "dialog small", "dialog .none"],
    );
    await p.keyboard.press("Escape");
    await p.locator(".where").click();
    await p.waitForTimeout(500);
    await check(p, "場所", ["dialog h2", ".shut", "#place-search"], ["dialog h2", "dialog .note"]);
    await p.keyboard.press("Escape");
    await steps.rest(p);
    await check(p, "着地-昼", [...HEAD, ...END], [...WORDS, ...ENDS]);
    await p.close();
    for (const [what, sky, hour] of [
      ["着地-夕方", "sapporo", 103],
      ["着地-夜", "nagaoka", 42],
      ["みぞれ", "nagaoka", 130],
      ["消えた", "tokyo", 24],
      ["雨", "nagaoka", 4],
      ["雪なし", "tokyo", 60],
    ]) {
      const q = await open({ sky, hour });
      if (!["雪なし"].includes(what)) await steps.rest(q);
      await q.waitForTimeout(600);
      await check(q, what, [...HEAD, ...END], [...WORDS, ...ENDS]);
      if (what === "雪なし") {
        await q.locator(".time").click();
        await q.waitForTimeout(500);
        await check(
          q,
          "雪のない一覧",
          ["dialog h2", ".shut", "dialog .note", "dialog .main"],
          ["dialog h2", "dialog .note", "dialog .main"],
        );
      }
      await q.close();
    }
    const wait = await open({ mock: { delay: 6000 }, raw: true });
    await wait.getByText(ja.loading.message).waitFor();
    await wait.waitForTimeout(500);
    await check(wait, "待つ", [...HEAD, ...LOW], WORDS);
    await wait.close();
    const off = await open({ mock: { status: 500 }, raw: true });
    await off.getByRole("heading", { name: ja.failed.title }).waitFor({ timeout: 20_000 });
    await off.waitForTimeout(500);
    await check(
      off,
      "届かない",
      [...HEAD, ".failed h2", ".failed > p", ".failed > button", ".shelf button"],
      [".where span", ".failed h2", ".failed p", ".failed .main", ".shelf b", ".shelf span"],
    );
    await off.close();
  }
}

/** 保存した結晶のページへ。入口は、止めたときと結末の画面にある */
const toBox = async (p) => {
  if (!(await p.locator(".end .more a").isVisible())) {
    await p.locator(".row .hold").click();
  }
  await p.locator(".more a:visible").click();
};
const y = (p) => p.evaluate(() => scrollY);
const storyOf = (p) => steps.text(p, ".end h2");
const atEnd = (p) => p.evaluate(() => scrollY >= document.documentElement.scrollHeight - innerHeight - 2);
const height = async (p) => Number((await steps.text(p, ".number b")).replaceAll(",", ""));

const walks = {
  async 初回の読み込み(t) {
    const p = await t.open({ mock: { delay: 3000 }, motion: true, raw: true });
    await p.getByText(ja.loading.message).waitFor();
    await t.shot(p, "asking");
    await steps.ready(p);
    ok((await steps.text(p, ".where")).includes("東京"), "場所の名");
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
    await p.evaluate(() => document.querySelector("canvas.view").dispatchEvent(new Event("touchstart")));
    await p.waitForTimeout(300);
    ok(await atEnd(p), "着いたのに、ページが終わりにない");
    ok(await p.locator("main.landed").count(), "触れたら、着いた場面から離れた");
  },
  async 止めて続ける(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 390, h: 844, touch: true });
    const press = async () => {
      const { x, y, width, height: tall } = await p.locator(".row .hold").boundingBox();
      await p.touchscreen.tap(x + width / 2, y + tall / 2);
    };
    await p.waitForTimeout(1500);
    await press();
    await p.locator(".row .hold", { hasText: ja.falling.resume }).waitFor();
    await p.waitForTimeout(700);
    const at = await height(p);
    await p.waitForTimeout(1500);
    eq(await height(p), at, "「止める」を押しても、落ちつづけている");
    await press();
    await p.locator(".row .hold", { hasText: ja.falling.stop }).waitFor();
    await p.waitForTimeout(3000);
    ok(at - (await height(p)) > 60, "「続ける」を押しても、落ちない");
    await press();
    await p.getByRole("button", { name: ja.falling.finish }).click();
    await p.waitForFunction(() => document.querySelector("main.landed"), null, { timeout: 30_000 });
  },
  async 送ると止まり続けられる(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 390, h: 640 });
    await p.mouse.move(200, 100);
    await p.mouse.wheel(0, 300);
    await p.waitForTimeout(3000);
    const at = await height(p);
    await p.waitForTimeout(2000);
    eq(await height(p), at, "手を離したあとも落ちている");
    await p.locator(".row .hold", { hasText: ja.falling.resume }).click();
    await p.waitForTimeout(3000);
    ok(at - (await height(p)) > 60, "「続ける」を押しても、落ちない");
    // キーボードの空白でも、ボタンが働く
    await p.locator(".row .hold").press("Space");
    await p.locator(".row .hold", { hasText: ja.falling.resume }).waitFor();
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
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".end")).opacity > 0.99, null, {
      timeout: 40_000,
    });
  },
  async いろいろな土地(t) {
    for (const [n, lat, lon] of [
      ["南極のとても長い名前の観測小屋の前", -77.85, 166.67],
      ["昼の来ない町", 78.2, 15.6],
      ["ニューカッスル・アポン・タイン", 54.97, -1.61],
    ]) {
      const p = await t.open({ sky: "sapporo", w: 390, h: 844, store: { name: n, lat, lon, tz: "Pacific/Auckland" } });
      await steps.at(p, 0.6);
      for (const s of await crowded(p, [...HEAD, ...LOW])) {
        t.fail(`${n}: ${s}`);
      }
      await t.shot(p, `land-${lat}`);
      await p.close();
    }
  },
  async 保存した結晶(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120, motion: true });
    await toBox(p);
    await p.getByRole("heading", { name: ja.box.empty[0] }).waitFor();
    await t.shot(p, "box-empty");
    // 戻ると、見ていた日時に戻る
    const when = async () => (await steps.when(p)).replace("2026年", "");
    await p.getByRole("link", { name: ja.box.back }).click();
    await steps.ready(p);
    ok((await when()).includes("12月30日"), `見ていた日時に戻らない ${await when()}`);
    await steps.at(p, 2);
    const letter = await storyOf(p);
    const b = p.locator(".two button").first();
    await b.click();
    await p.getByRole("link", { name: boxWith("1") }).waitFor();
    eq(await b.getAttribute("aria-pressed"), "true", "収めた印");
    await t.shot(p, "kept");
    await b.click();
    await p.getByRole("button", { name: ja.notice.undo }).click();
    await p.getByRole("link", { name: boxWith("1") }).waitFor();
    await toBox(p);
    const one = p.locator("li a");
    await one.first().waitFor();
    eq(await one.count(), 1, "標本の数");
    await p.waitForTimeout(900);
    await t.shot(p, "box-one");
    await p.getByRole("link", { name: ja.box.back }).click();
    await steps.ready(p);
    await p.waitForTimeout(500);
    ok(await atEnd(p), "地上から開いたのに、上空へ戻った");
    await toBox(p);
    await one.first().waitFor();
    await one.click();
    await steps.ready(p);
    eq(await storyOf(p), letter, "保存した結晶の文が違う");
    eq(await p.getByText(ja.status.received).count(), 0, "自分の標本を、届いた空と言っている");
    await steps.at(p, 2);
    eq(await p.locator(".two button").first().getAttribute("aria-pressed"), "true", "開いた標本が収めた印でない");
    await p.getByRole("button", { name: ja.letter.home }).click();
    await steps.ready(p);
    ok((await steps.text(p, ".where")).includes("東京"), "いまいる場所へ戻らない");
  },
  async 結晶をたくさん保存する(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await steps.at(p, 2);
    await p.locator(".two button").first().click();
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
    await toBox(p);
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
    eq(await steps.text(q, ".status"), ja.status.received, "共有された結晶だと伝えていない");
    await t.shot(q, "received");
    const broken = await t.open({ url: url.slice(0, -6), raw: true });
    await broken.locator(".toast", { hasText: ja.notice.brokenLinkAtOpen }).waitFor();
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
    await p.getByRole("heading", { name: like(ja.places.near) }).waitFor();
    // 断られたら、わけを伝えて、時間帯からの推定だと示す
    const q = await t.open({ url });
    await steps.at(q, 2);
    await q.getByRole("button", { name: ja.letter.home }).click();
    await q.locator(".toast", { hasText: ja.places.locateDenied }).waitFor();
    await steps.ready(q);
    const where = await steps.text(q, ".where");
    ok(where.includes("東京"), `推定の街へ行かない ${where}`);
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
  /** アプリが動き始める前の一枚と、動き始めた後の空の色が、どの時刻でも同じ系統であること */
  async 最初の一枚(t) {
    for (const [hour, lo, hi, what] of [
      [3, 200, 255, "昼"],
      [7.4, 200, 255, "夕方"],
      [8, 90, 130, "日が沈んだ後"],
      [15, 0, 90, "夜"],
      [22, 200, 255, "朝"],
    ]) {
      const p = await t.open({ hour, raw: true, url: "about:blank" });
      // 部品が届かず、HTML だけが表示されたところ
      await p.route(/assets\/.*\.js/, () => undefined);
      await p.goto(base, { waitUntil: "commit" });
      await p.locator(".say").waitFor();
      const v = await p.evaluate(() => {
        const sky = getComputedStyle(document.querySelector(".sky"), "::before").backgroundImage;
        return Math.max(...(/rgb\((\d+), (\d+), (\d+)\) 42%/.exec(sky) ?? [0, -1]).slice(1).map(Number));
      });
      ok(v >= lo && v <= hi, `${what}の最初の色が合わない ${v}`);
      for (const s of await faint(p, [".where span", ".say"])) t.fail(`${what}: ${s}`);
      await t.shot(p, `first-${hour}`);
      await p.close();
    }
  },
  /** 通知が、ボタンにも高度にも結晶にも重ならず、語の途中で折れないこと */
  async 通知の位置(t) {
    for (const [w, h] of [
      [320, 568],
      [393, 852],
      [844, 390],
      [1280, 800],
    ]) {
      const p = await t.open({
        w,
        h,
        sky: "nagaoka",
        init: () => {
          IDBObjectStore.prototype.put = () => {
            throw new Error("no");
          };
          Object.defineProperty(navigator, "clipboard", {
            value: { writeText: () => Promise.reject(new Error("no")) },
          });
          document.execCommand = () => false;
          AudioContext.prototype.resume = () => Promise.reject(new Error("no"));
        },
      });
      const look = async (what) => {
        await p.locator(".toast").waitFor();
        await p.waitForTimeout(450);
        await t.shot(p, `notice-${w}x${h}-${what}`);
        for (const s of await crowded(p, [".toast", ...HEAD, ".hold", ".number", ".two button", ".main", ".more a"]))
          t.fail(`${w}x${h} ${what}: ${s}`);
        const torn = await p.evaluate(() =>
          [...document.querySelectorAll(".toast p > span, .toast label > span > span")].some(
            (e) => e.getBoundingClientRect().height > 30,
          ),
        );
        ok(!torn, `${w}x${h} ${what}: 文が途中で折れる`);
      };
      await steps.rest(p);
      await p.getByRole("button", { name: ja.tools.keep }).click();
      await look("結末");
      // 結晶は、文のある所より上にいる
      await p.getByRole("button", { name: ja.tools.send }).click();
      await p.locator(".toast input").waitFor();
      await look("リンク");
      await p.locator(".toast button").click();
      await p.close();
      const q = await t.open({ w, h, sky: "nagaoka", url: `${base}#s=broken`, raw: true });
      await q.locator(".toast").waitFor();
      eq(await crowded(q, [".toast", ...HEAD, ".low .bar", ".low > .say"]), [], `${w}x${h} 開いた直後`);
      await q.close();
    }
  },
  /** 保存した件数で「保存した結晶」の幅が変わっても、字とボタンと結晶が重ならないこと */
  async 保存の件数と重なり(t) {
    const sizes = [
      [320, 568],
      [360, 640],
      [375, 667],
      [393, 852],
      [667, 375],
      [844, 390],
      [1280, 800],
      // 320x568 と 844x390 を 1.25 倍に拡大したとき
      [256, 454],
      [675, 312],
    ];
    for (const [sky, hour] of [
      ["nagaoka", 120],
      ["nagaoka", 130],
    ]) {
      for (const n of [0, 1, 12]) {
        const p = await t.open({
          sky,
          hour,
          init: `{
            const all = IDBObjectStore.prototype.getAll;
            const { get } = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "result");
            IDBObjectStore.prototype.getAll = function (...a) {
              const r = all.apply(this, a);
              const more = Array.from({ length: ${n} }, (_, i) => ({ id: "x" + i, code: "x", name: "", plate: "", size: 1, saved: i }));
              if (this.name === "specimens") Object.defineProperty(r, "result", { get: () => [...get.call(r), ...more] });
              return r;
            };
            IDBObjectStore.prototype.put = () => { throw new Error("no"); };
            AudioContext.prototype.resume = () => Promise.reject(new Error("no"));
            window.AudioContext = class { constructor() { throw new Error("no"); } };
          }`,
        });
        for (const [w, h] of sizes) {
          await p.setViewportSize({ width: w, height: h });
          await p.waitForTimeout(250);
          const look = async (what, end, big = true) => {
            for (const f of overlaps(await measure(p), end, big)) t.fail(`${w}x${h} 保存${n} ${what}: ${f}`);
          };
          for (const f of [0.3, 0.5, 0.7, 0.9]) {
            await steps.at(p, f, 150);
            await look("止めた", false, f > 0.35);
          }
          await p.locator(".sound").click();
          await p.locator(".toast").waitFor();
          await p.waitForTimeout(450);
          await look("止めて通知", false);
          await steps.at(p, 2, 350);
          await p.locator(".end .two").waitFor();
          await look("結末", true);
          await p.locator(".two button").first().click();
          await p.waitForTimeout(450);
          await look("結末の通知", true);
        }
        await p.close();
      }
    }
  },
  /** 保存した日時が 2 けたどうしのとき、一覧の文が語の途中で折れないこと */
  async 語の途中の改行(t) {
    const widths = [320, 360, 375, 393, 412, 430];
    const p = await t.open({ sky: "nagaoka", hour: 122.15 });
    const look = async (what) => {
      for (const w of widths) {
        await p.setViewportSize({ width: w, height: 700 });
        await p.waitForTimeout(150);
        for (const s of await torn(p)) t.fail(`${what} 幅${w}: ${s}`);
      }
    };
    for (const f of [0.2, 0.5, 0.8]) {
      await steps.at(p, f, 200);
      await look("止めた");
    }
    await steps.rest(p);
    await look("結末");
    await p.locator(".two button").first().click();
    await p.getByRole("link", { name: boxWith("1") }).waitFor();
    // 2 列に並ぶ数にする
    await p.evaluate(
      () =>
        new Promise((done) => {
          indexedDB.open("snows-arrives").onsuccess = ({ target }) => {
            const all = target.result.transaction("specimens", "readwrite").objectStore("specimens");
            all.getAll().onsuccess = (e) => {
              for (const id of ["a", "b", "c"]) all.put({ ...e.target.result[0], id });
              setTimeout(done, 200);
            };
          };
        }),
    );
    await p.goto(`${base}box`);
    await p.locator("li a").nth(3).waitFor();
    ok(/\d\d時\d\d分/.test(await p.locator("li small").first().innerText()), "時刻が 2 けたでない");
    await look("一覧");
    await t.shot(p, "box-torn");
    // 横長で、1 枚から 4 枚のとき
    for (const n of [4, 3, 2, 1]) {
      for (const [w, h] of [
        [568, 320],
        [640, 360],
        [667, 375],
        [700, 375],
        [768, 375],
        [844, 390],
        [932, 430],
      ]) {
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(150);
        for (const s of await torn(p)) t.fail(`一覧 ${n} 枚 ${w}x${h}: ${s}`);
        ok(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${n} 枚 ${w}x${h} 横にはみ出す`,
        );
      }
      await p.evaluate(
        () =>
          new Promise((done) => {
            indexedDB.open("snows-arrives").onsuccess = ({ target }) => {
              const all = target.result.transaction("specimens", "readwrite").objectStore("specimens");
              all.getAllKeys().onsuccess = (e) => {
                all.delete(e.target.result[0]);
                setTimeout(done, 200);
              };
            };
          }),
      );
      if (n > 1) {
        await p.reload();
        await p
          .locator("li a")
          .nth(n - 2)
          .waitFor();
      }
    }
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
    ok((await steps.text(p, ".where")).includes("札幌"), "札幌にならない");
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
    await q.getByRole("heading", { name: like(ja.places.near, "北緯45.4") }).waitFor();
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
  async 日時を選ぶ(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120, w: 390, h: 664, touch: true });
    await steps.at(p, 0.4);
    await p.locator(".time").click();
    const rows = p.locator("dialog li button");
    await rows.first().waitFor();
    eq(await rows.count(), 3, "時間帯の数");
    eq(await p.locator('dialog [aria-current="true"]').count(), 1, "いま見ている時間帯の印");
    ok(await p.getByText(ja.dates.none).count(), "雪の降らない日が並んでいない");
    await p.waitForFunction(() => document.querySelectorAll("dialog canvas.ready").length === 3, null, {
      timeout: 60_000,
    });
    await t.shot(p, "days");
    const hour = /(\d+時)の/.exec(await steps.text(p, "dialog li:last-child button span"))[1];
    await rows.last().click();
    await steps.ready(p);
    ok((await steps.when(p)).startsWith(`1月2日${hour}`), `一覧に書いた時刻が開かない ${await steps.when(p)} ${hour}`);
    ok((await y(p)) < 5, "上空から始まらない");
  },
  async 次の雪を見る(t) {
    const p = await t.open({ sky: "nagaoka", hour: 120 });
    await steps.at(p, 2);
    const want = await steps.text(p, ".end .main span");
    await p.locator(".end .main").click();
    await steps.ready(p);
    ok((await steps.when(p)).startsWith(want), `ボタンに書いた日時が開かない ${await steps.when(p)} ${want}`);
  },
  async 時差が半端な土地(t) {
    const store = { name: "カトマンズ", lat: 27.7, lon: 85.32, tz: "Asia/Kathmandu" };
    const p = await t.open({ store, sky: "nagaoka" });
    const when = await steps.when(p);
    ok(/時45分/.test(when), `分がない ${when}`);
    await p.locator(".time").click();
    await p.locator("dialog li button").first().waitFor();
    await t.shot(p, "nepal");
  },
  async 共有された結晶の日時(t) {
    const from = await t.open({ sky: "nagaoka", hour: 120, permissions: ["clipboard-read", "clipboard-write"] });
    await steps.at(from, 2);
    await from.getByRole("button", { name: ja.tools.send }).click();
    await from.getByRole("button", { name: ja.tools.copied }).waitFor();
    const url = await from.evaluate(() => navigator.clipboard.readText());
    const p = await t.open({ url });
    await p.locator("p.time").waitFor();
    eq(await p.locator("button.time").count(), 0, "選べない日時がボタンになっている");
    await t.shot(p, "received-days");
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
    ok(!(await steps.text(p, ".time")).includes(ja.status.received), "入っている空なのに、共有されたと言っている");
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
    for (let i = 0; i < 9; i++) {
      await p.keyboard.press("Tab");
      names.push(
        await p.evaluate(() => {
          const e = document.activeElement;
          return e === document.body ? "" : e.getAttribute("aria-label") || e.innerText;
        }),
      );
    }
    for (const want of [ja.header.placeLabel, ja.header.momentLabel, ja.tools.soundOn, ja.falling.stop]) {
      ok(
        names.some((n) => like(want).test(n)),
        `Tab で届かない: ${want} / ${names}`,
      );
    }
    await p.locator(".time").focus();
    await p.keyboard.press("Enter");
    await p.locator("dialog[open]").waitFor();
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
    eq(await p.locator("dialog[open]").count(), 0, "Esc で閉じない");
    ok(await p.evaluate(() => document.activeElement.classList.contains("time")), "焦点が戻らない");
    await steps.ready(p);
    await steps.at(p, 2);
    for (const want of [ja.tools.keep, ja.tools.send, ja.letter.nextSnow]) {
      const b = p.locator(".end button", { hasText: want });
      await b.focus();
      ok(await b.evaluate((e) => e === document.activeElement), `Tab で届かない: ${want}`);
    }
    await p.evaluate(() => document.activeElement.blur());
    await steps.at(p, 0);
    await p.keyboard.press("PageDown");
    await p.waitForFunction(() => scrollY > 100, null, { timeout: 5000 });
  },
  async 読み上げの検査(t) {
    for (const hour of [120, 42]) {
      const p = await t.open({ dark: hour === 42, sky: "nagaoka", hour });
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
      await p.locator(".two button").first().click();
      await p.getByRole("link", { name: boxWith("1") }).waitFor();
      await p.locator(".where").click();
      await p.waitForTimeout(500);
      await t.shot(p, `places-${hour}`);
      await run("場所");
      await p.keyboard.press("Escape");
      await p.waitForTimeout(200);
      await toBox(p);
      await p.locator("li").waitFor();
      await run("保存した結晶");
    }
  },
  縦長の大きさ: (t) =>
    fits(t, [
      [320, 568],
      [360, 640],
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
  async 動きを減らす設定でも最後まで進む(t) {
    const p = await t.open({ sky: "nagaoka", init: counted });
    const from = await height(p);
    await p.waitForTimeout(6000);
    ok(from - (await height(p)) > 60, "触れずに待っても、落ちない");
    await p.locator(".row .hold").click();
    const count = () => p.evaluate(() => window.frames_);
    for (let i = 0, was = -1; i < 12 && was !== (was = await count()); i++) {
      await p.waitForTimeout(1000);
    }
    const [a, b] = [await count(), await height(p)];
    await p.waitForTimeout(1500);
    eq([await count(), await height(p)], [a, b], "止まらない");
    await p.locator(".row .hold").click();
    await p.waitForFunction(() => document.querySelector("main.landed"), null, { timeout: 90_000 });
  },
  async 隠れているあいだも落ちる(t) {
    const p = await t.open({ motion: true, sky: "nagaoka", w: 700, h: 500, init: counted });
    await steps.at(p, 0.2, 1500);
    const hide = (v) =>
      p.evaluate((v) => {
        Object.defineProperty(document, "hidden", { value: v, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, v);
    await p.locator(".row .hold", { hasText: ja.falling.resume }).click();
    await p.waitForTimeout(1000);
    const from = await height(p);
    await hide(true);
    await p.waitForTimeout(300);
    const a = await p.evaluate(() => window.frames_);
    await p.waitForTimeout(700);
    eq(await p.evaluate(() => window.frames_), a, "隠れても描いている");
    await p.clock.fastForward(600_000);
    await p.waitForTimeout(1300);
    await hide(false);
    await p.waitForTimeout(500);
    const fell = from - ((await p.locator(".number b").count()) ? await height(p) : 0);
    t.note(`10分で ${fell}m`);
    // 10 分あれば、落下の終わりまで届く
    ok(fell > 1500, `10分で落ちた高さ ${fell}`);
  },
  async 記憶量(t) {
    const p = await t.open({ w: 600, h: 500, sky: "nagaoka" });
    const cdp = await p.context().newCDPSession(p);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6;
    };
    const turn = async (n) => {
      for (let i = 0; i < n; i++) {
        await p.locator(".time").click();
        const rows = p.locator("dialog li button");
        await rows.nth(i % (await rows.count())).click();
        await p.waitForTimeout(260);
      }
    };
    await turn(12);
    const a = await heap();
    await turn(36);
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
    const missing = await p.evaluate(() => {
      const words = [...new Set(document.querySelector("main").innerText)];
      return [...document.fonts]
        .filter((f) => f.status === "error")
        .flatMap((f) =>
          words.filter((c) =>
            f.unicodeRange.split(",").some((r) => {
              const [a, b = a] = r.trim().slice(2).split("-");
              return c.codePointAt(0) >= Number.parseInt(a, 16) && c.codePointAt(0) <= Number.parseInt(b, 16);
            }),
          ),
        );
    });
    t.note(`控えのない字: ${missing.join("")}`);
    ok(faces.filter((x) => x === "loaded").length >= 2 && !faces.includes("error"), "書体が控えられていない");
    await toBox(p);
    await p.getByRole("heading", { name: ja.box.empty[0] }).waitFor();
  },
  async 雪のない空(t) {
    const p = await t.open({ sky: "tokyo", hour: 60 });
    ok(like(ja.letter.title.none).test(await storyOf(p)), "雪のない予報の文");
    eq(await p.locator(".two").count(), 0, "ないものを保存しようとしている");
    await t.shot(p, "none");
    const main = p.locator(".end .main");
    await main.waitFor();
    const goal = (await main.innerText()).replace(ja.letter.seek.replace("{place}", ""), "");
    await main.click();
    await steps.ready(p);
    ok((await steps.text(p, ".where")).includes(goal), `${goal} へ行かない`);
  },
  async 雨と途中で消える雪(t) {
    for (const [sky, hour, ending] of [
      ["nagaoka", 4, "rain"],
      ["tokyo", 24, "gone"],
    ]) {
      const p = await t.open({ sky, hour });
      for (const f of [0.4, 0.9]) {
        await steps.at(p, f);
        await t.shot(p, `${ending}-${f}`);
      }
      await steps.rest(p);
      ok(like(ja.letter.title[ending]).test(await storyOf(p)), ending);
      eq(await p.locator(".two").count(), 0, "届かなかった結晶を保存しようとしている");
      eq(await p.locator(".end .main").count(), 1, "主な操作が一つでない");
      await t.shot(p, `${ending}-end`);
      await p.close();
    }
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
      // 結晶は、その時刻にいま降っている雪から始まる
      await p.clock.install({ time: o.hour === undefined ? NOW : START + o.hour * 3600e3 + 60e3 });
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
