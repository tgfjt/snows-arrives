<script lang="ts">
  import { onMount, tick } from "svelte";
  import { airAt, smooth } from "../core/sky.ts";
  import type { Sky } from "../core/sky.ts";
  import { DZ, FALL, fateOf } from "../core/fate.ts";
  import type { Fate } from "../core/fate.ts";
  import { cellsFor } from "../core/grow.ts";
  import { pack, unpack } from "../core/code.ts";
  import { degrees, duration, ending, growsAt, layerLine, letter, metres, stepAt } from "../core/letter.ts";
  import { bareStrip, colourAt, css, DARK, inkOn, luminance, PALE, STRIP, stripOf } from "../core/strip.ts";
  import type { Rgb, Strip } from "../core/strip.ts";
  import { locatePlace, locateTrouble, placeFromClock, placeOf } from "../data/places.ts";
  import type { Place } from "../data/places.ts";
  import { askSky, HOURS } from "../data/source.ts";
  import type { SkyWeek } from "../data/source.ts";
  import { SAMPLES } from "../data/samples.ts";
  import { specimens } from "../data/store.ts";
  import type { Specimen } from "../data/store.ts";
  import { drawFlat, extent, frozenAt } from "../render/plate.ts";
  import { makeStage } from "../render/stage.ts";
  import type { Frame, Stage } from "../render/stage.ts";
  import type { Ask, Grown } from "../render/grow.worker.ts";
  import { openBell } from "../sound/bell.ts";
  import type { Bell } from "../sound/bell.ts";
  import { scoreOf } from "../sound/score.ts";
  import Chooser from "./Chooser.svelte";
  import Toast from "./Toast.svelte";
  import type { Note } from "./Toast.svelte";
  import { Descent, pixelsPerMetre, trueSpeed } from "./descent.ts";
  import { locale, lines as rows, t } from "../text/index.ts";
  import { dayWord, fullMomentWord, hourWord, local, momentIn, offsetOf } from "./time.ts";

  type Phase = "asking" | "ready" | "failed";

  // ---- 空 ----
  let phase = $state<Phase>("asking");
  let progress = $state(0);
  let place = $state<Place | null>(null);
  let guessed = $state(false);
  let date = $state("");
  let week = $state.raw<SkyWeek | null>(null);
  let stale = $state(false);
  let index = $state(0);
  /** 人から届いた、または標本箱から開いた空 */
  let parcel = $state.raw<Sky | null>(null);
  /** その空の出どころ。人のリンクか、自分の標本箱か、アプリに入っている見本か */
  let origin = $state<"link" | "box" | "app">("link");
  let boxRead = $state(false);
  let locating = $state(false);
  let seed = $state(1);
  let clock = $state(0);

  const fates = $derived.by((): Array<Fate | null> => {
    if (!week) {
      return [];
    }
    const ground = place?.ground ?? week.ground;
    return week.hours.map((levels) => (levels ? fateOf({ levels, ground }) : null));
  });
  const sky = $derived.by((): Sky | null => {
    if (parcel) {
      return parcel;
    }
    const levels = week?.hours[index];
    if (!week || !place || !levels) {
      return null;
    }
    const time = (week.start + index) * 3600;
    return {
      name: place.name,
      lat: place.lat,
      lon: place.lon,
      ground: place.ground ?? week.ground,
      time,
      offset: offsetOf(place.tz, time),
      levels,
    };
  });
  const fate = $derived(sky ? fateOf(sky) : null);
  const strip = $derived(sky && fate ? stripOf(sky, fate.top) : null);
  /** データを待つあいだと届かないときは、その場所のいまの明るさだけの空 */
  const bare = $derived(bareStrip(clock || 1_798_239_600, place?.lat ?? 36, place?.lon ?? 138));
  const shownStrip = $derived(strip ?? bare);
  const ground = $derived(sky?.ground ?? 0);
  const nowIndex = $derived(week && !parcel ? Math.floor(clock / 3600) - week.start : -1);
  const at = $derived(sky ? local(sky.time, sky.offset) : null);
  const today = $derived(sky ? local(clock, sky.offset) : null);
  const heading = $derived.by(() => {
    const name = parcel?.name ?? place?.name;
    return name ? t("header.heading", { place: name }) : t("header.unknownPlace");
  });
  const thisYear = $derived(local(clock, 0).year);
  const moment = $derived(at ? (parcel ? fullMomentWord(at) : momentIn(at, thisYear)) : "");
  const said = $derived(fate ? letter(fate) : []);
  const code = $derived(sky ? pack({ sky, seed }) : "");
  const worth = (f: Fate | null): boolean => f !== null && f.ending !== "none" && f.size > 0.45;
  const nextSnow = $derived.by(() => {
    const from = Math.max(index, nowIndex);
    const good = (f: Fate | null) => f !== null && (f.ending === "snow" || f.ending === "sleet") && f.size > 0.4;
    let i = from + 1;
    // いま見ている雪がやむまで飛ばし、次の雪雲の始まりを指す
    while (i < fates.length && good(fates[i]) && good(fates[from])) {
      i++;
    }
    while (i < fates.length && !good(fates[i])) {
      i++;
    }
    return i < fates.length ? i : -1;
  });
  const openingTime = $derived.by(() => {
    if (index === nowIndex && !parcel) {
      return t("opening.now");
    }
    return at && today ? t("opening.later", { day: dayWord(at, today), hour: hourWord(at) }) : "";
  });
  const nextSnowLabel = $derived.by(() => {
    if (!week || !place || nextSnow < 0) {
      return "";
    }
    const unix = (week.start + nextSnow) * 3600;
    const o = offsetOf(place.tz, unix);
    const l = local(unix, o);
    return t("letter.nextSnow", { day: dayWord(l, local(clock, o)), hour: hourWord(l) });
  });
  /** 題の下に添える、この空の素性 */
  const status = $derived.by(() => {
    if (parcel) {
      if (origin === "app") {
        return t("status.bundled");
      }
      return origin === "box" || !boxRead ? "" : t("status.received");
    }
    if (phase !== "ready") {
      return "";
    }
    if (stale) {
      return t("status.stale");
    }
    if (index !== nowIndex && nowIndex >= 0 && !date) {
      const f = fates[nowIndex] ?? null;
      if (f?.ending === "none") {
        return t("status.noSnowNow");
      }
      if (f && !worth(f)) {
        return t("status.tinySnowNow");
      }
    }
    return guessed ? t("status.guessedPlace") : "";
  });
  // 新しい空を待つあいだに、タブに前の場所の高度を残さない
  $effect(() => {
    if (!fate && place) {
      document.title = heading;
    }
  });
  const signed = (n: number, places: number): string => n.toFixed(places).replace("-", t("number.minus"));

  /** 通信がなくても落ちられる、前に取り寄せた実際の空 */
  const samples = SAMPLES.flatMap((s) => unpack(s) ?? []);

  // ---- 画面 ----
  let canvas: HTMLCanvasElement;
  let flat = $state<HTMLCanvasElement>();
  let block = $state<HTMLDivElement>();
  let after = $state<HTMLDivElement>();
  let boxLink = $state<HTMLAnchorElement>();
  let print = $state("");
  let noGl = $state(false);
  let W = $state(1280);
  let H = $state(800);
  let small = $state(false);
  /** 選ぶ面が下から出る画面で、それが占める高さの割合。横に出る画面では 0。Chooser.svelte の max-height と揃える */
  let sheet = 0;
  let altitude = $state(0);
  let landed = $state(0);
  let grown = $state(false);
  let held = $state(false);
  let spoken = $state("");
  let hinting = $state(false);
  let toast = $state<Note | null>(null);
  let choosing = $state(false);
  $effect(() => {
    if (choosing && show) {
      show = null;
      reading = null;
    }
  });
  let box = $state.raw<Array<Specimen>>([]);
  let sound = $state(false);
  let hasRead = $state(false);
  /** 触れて読んでいる高さ。0 = 雲のてっぺん、1 = 地上 */
  let reading = $state<number | null>(null);
  let inkTop = $state("#f4f8fc");
  let inkLow = $state("#f4f8fc");
  let tip = $state({ x: 0, y: 0 });
  let spot = $state({ x: 640, y: 400, r: 200 });

  const span = $derived(fate ? fate.top - ground : 1);
  const perMetre = $derived(pixelsPerMetre(span, H));
  const fallPx = $derived(fate ? Math.round(span * perMetre) : 0);
  const kept = $derived(box.some((s) => s.code === code));
  const readHeight = $derived(reading === null || !fate ? null : fate.top - reading * span);
  const shownHeight = $derived(readHeight ?? altitude);
  const air = $derived(sky ? airAt(sky.levels, shownHeight) : null);
  const growing = $derived(fate !== null && growsAt(fate, shownHeight));
  const layer = $derived(fate ? layerLine(fate, altitude) : "");
  const intro = $derived(fate !== null && fate.ending !== "none" && altitude > fate.birth - span * 0.02);
  /** 雪として地上に着くときだけ、着くまでの時間を言う */
  const arriving = $derived(fate !== null && (fate.ending === "snow" || fate.ending === "sleet") && altitude > ground);
  const remaining = $derived.by(() => {
    const s = (altitude - ground) / FALL;
    return s < 600 ? t("measure.minutes", { minutes: Math.max(1, Math.round(s / 60)) }) : duration(s, String);
  });
  /** 結晶のつまみが指す高さを、読み上げる言葉。伸びていない高さで「伸びた」とは言わない */
  const heightWords = $derived.by(() => {
    if (!fate || !air) {
      return "";
    }
    const values = { height: metres(shownHeight), temp: degrees(air.t) };
    return growing
      ? t("reading.spoken", values)
      : t("falling.spoken", { ...values, layer: layerLine(fate, shownHeight) });
  });
  const readable = $derived(fate !== null && fate.ending !== "none" && grown);
  /** 読んでいる高さの話をしている行 */
  const spokenFrom = $derived.by(() => {
    if (readHeight === null) {
      return null;
    }
    return said.find((l) => l.from >= readHeight && l.to <= readHeight)?.from ?? null;
  });

  // 毎フレーム動くものは、反応の外に置く
  const fall = new Descent();
  let stage: Stage | null = null;
  let bell: Bell | null = null;
  let worker: Worker | null = null;
  let busy = false;
  let askId = 0;
  let grid: Float32Array | null = null;
  let maxCells: Array<number> = [];
  let fullCells = 3;
  let landedCells = 3;
  let rest = { x: 0, y: 0, r: 1 };
  let ink = { x: 0, y: 0, w: 0, h: 0 };
  /** 選ぶ面を開いているあいだ、結晶が右へよける度合い（0〜1） */
  const PANEL = 452;
  let aside = 0;
  let raf = 0;
  let last = 0;
  let skip = false;
  let alive = 0;
  let readU = 0;
  let readGlow = 0;
  let quality = 1;
  let slow = 0;
  let still = false;
  /** 手を離している時刻の起点 */
  let lastInput = 0;
  let touching = false;
  /** 自分で動かしたスクロール位置。これと違えば、人が動かした */
  let mine = 0;
  /** スクロールの刻みより細かい端数 */
  let carry = 0;
  let bound = 1;
  let glide: { from: number; to: number; start: number; ms: number; ease: (p: number) => number } | null = null;
  let show = $state.raw<{ start: number } | null>(null);
  let shown = false;
  let light: [number, number] = [-0.5, 0.72];
  let light2: [number, number] = [-0.5, 0.72];
  let hiddenAt = 0;
  let tabCells = -1;
  let speakTimer: ReturnType<typeof setTimeout> | undefined;
  let askTimer: ReturnType<typeof setTimeout> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let introTimer: ReturnType<typeof setTimeout> | undefined;
  let keep: number | null = null;

  function wake() {
    if (!raf && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function jumpTo(y: number) {
    glide = null;
    show = null;
    carry = 0;
    scrollTo({ top: y, behavior: "instant" });
    mine = scrollY;
    fall.place(scrollY);
    wake();
  }
  /** 端数を持ち越しながら、スクロール位置を動かす */
  function nudge(y: number) {
    const whole = Math.round(y);
    carry = y - whole;
    if (whole !== Math.round(scrollY)) {
      scrollTo({ top: whole, behavior: "instant" });
      mine = scrollY;
    }
  }

  /** 着地した結晶と手紙の置き場所を、組み上がった文字を測って決める */
  function settle() {
    if (!block || !after) {
      return;
    }
    const left = Math.min(...[...block.children].map((e) => e.getBoundingClientRect().left));
    const area = block.getBoundingClientRect();
    const top = area.top - (block.closest("section")?.getBoundingClientRect().top ?? 0);
    ink = { x: area.left, y: top, w: area.width, h: area.height };
    if (small) {
      // 手紙とのあいだに、読みかたの一行が入る
      const room = top - 84 - (H > 700 ? 34 : 6);
      rest = { x: W * 0.5, y: 84 + room * 0.5, r: Math.min(W * 0.4, room * 0.48) };
      tip = { x: W * 0.5, y: H > 700 ? top - 34 : -99 };
    } else {
      const room = left - 24;
      const r = Math.min(H * 0.4, room * 0.4);
      rest = { x: Math.max(r + 48, room * 0.5), y: H * 0.48, r };
      tip = { x: rest.x, y: Math.min(rest.y + r + 18, H - 44) };
      if (H <= 560 && W > H) {
        // 背の低い画面では、左に操作、右に手紙。結晶はそのあいだ
        const from = after.getBoundingClientRect().right;
        const width = left - from - 16;
        rest = { x: from + width / 2 + 8, y: H * 0.52, r: Math.min(width * 0.46, H * 0.4) };
        // 操作の上のほうが広く取れるなら、そちらに置く
        const low = after.getBoundingClientRect().top - (after.closest("section")?.getBoundingClientRect().top ?? 0);
        const above = Math.min(left * 0.44, (low - 84) * 0.48);
        if (above > rest.r) {
          rest = { x: left * 0.5, y: 84 + (low - 84) * 0.5, r: above };
        }
      }
    }
  }

  /** 高さ h まで落ちたときの、結晶のいちばん大きかった半径（格子の目の数） */
  const cellsAt = (h: number): number =>
    fate ? (maxCells[Math.min(maxCells.length - 1, Math.max(0, Math.round((fate.steps[0].h - h) / DZ)))] ?? 3) : 3;

  interface View {
    u: number;
    land: number;
    cx: number;
    cy: number;
    radius: number;
    cells: number;
    melt: number;
  }
  function view(): View {
    const full = small ? Math.min(W * 0.42, H * 0.27) : Math.min(W * 0.36, H * 0.38);
    const u = fallPx ? Math.min(1, Math.max(0, fall.pos / fallPx)) : 0;
    const land = fallPx ? smooth(0, 1, (fall.pos - fallPx) / H) : 0;
    const cy = small ? H * 0.42 : H * 0.48;
    let radius = full + (rest.r - full) * land;
    let cells = 60;
    let melt = 0;
    if (fate && fate.ending !== "none") {
      const h = fate.top - u * span;
      cells = cellsAt(h);
      const part = (cells / fullCells) ** 0.62;
      radius *= part + (1 - part) * land;
      melt = smooth(0.25, 0.95, stepAt(fate, h)?.melt ?? 0);
      // 着いたあとは、いちばん大きかったときの輪郭が収まる大きさで見せる
      const whole = fullCells;
      cells += (whole * 1.01 - cells) * land;
    }
    let cx = W * 0.5 + (rest.x - W * 0.5) * land;
    let y = cy + (rest.y - cy) * land;
    if (aside > 0.001 && sheet) {
      // 下から出る紙の上に残った所へ収める。時刻を変えた結果が、その場で見える
      const room = H * (1 - sheet) - 84;
      y += (84 + room / 2 - y) * aside;
      radius += (Math.min(radius, room / 2 - 10) - radius) * aside;
    } else if (aside > 0.001) {
      // 選ぶ面と手紙のあいだに収める
      const open = (PANEL + W) / 2;
      cx += (open + ((PANEL + ink.x) / 2 - open) * land - cx) * aside;
      radius += (Math.min(radius, (ink.x - PANEL) / 2 - 20) - radius) * land * aside;
    }
    return {
      u,
      land,
      cx,
      cy: y,
      radius,
      cells,
      melt,
    };
  }
  const NOWHERE: [number, number, number, number] = [-9e3, -9e3, -9e3, -9e3];
  /** いま字のある場所。手紙と、左下の計器 */
  const words = (): Frame["text"] => {
    const y = fallPx + H - scrollY;
    return [
      landed > 0.02 ? [ink.x, ink.y + y, ink.x + ink.w, ink.y + y + ink.h] : NOWHERE,
      landed < 0.3 ? [0, H - 210, small ? 200 : 260, H] : NOWHERE,
    ];
  };
  /** 結晶のままでは地上に着かなかったか */
  const lost = (): boolean => fate?.ending === "rain" || fate?.ending === "gone";

  const speedUp = (p: number): number => (p < 0.12 ? (p * p) / 0.24 : p - 0.06) / 0.94;
  const easeOut = (p: number): number => 1 - (1 - speedUp(p)) ** 2.1;
  const easeBoth = (p: number): number => p * p * p * (p * (p * 6 - 15) + 10);

  function frame(now: number) {
    raf = 0;
    const idle = now - lastInput > 260 && !touching;
    // 静かに降っているあいだは、描く回数を半分にして電力を抑える
    if (idle && !glide && !show && Math.abs(fall.v) < 12 && Math.abs(readGlow - (reading === null ? 0 : 1)) < 0.01) {
      skip = !skip;
      if (skip) {
        raf = requestAnimationFrame(frame);
        return;
      }
    } else {
      skip = false;
    }
    const raw = now - last;
    const dt = Math.min(0.05, Math.max(0.001, raw / 1000));
    last = now;
    advance(now, Math.min(0.5, raw / 1000), idle);

    const before = fallPx ? fall.pos / fallPx : 0;
    const zone = fallPx ? smooth(0, 1, (scrollY - fallPx) / H) : 0;
    fall.step(dt, scrollY + carry, zone, still || phase !== "ready" ? 0 : trueSpeed(perMetre));
    const v = view();

    const target = reading === null ? 0 : 1;
    readGlow += (target - readGlow) * (1 - Math.exp(-dt / (still ? 0.001 : target ? 0.07 : 0.16)));
    if (reading !== null) {
      readU += (reading - readU) * (1 - Math.exp(-dt / (readGlow < 0.2 ? 0.001 : 0.06)));
    }
    const push = choosing && (sheet || W > 900) ? 1 : 0;
    aside += (push - aside) * (1 - Math.exp(-dt / (still ? 0.001 : 0.16)));
    alive += ((grid ? 1 : 0) - alive) * (1 - Math.exp(-dt / (still ? 0.001 : 0.18)));
    light = [light[0] + (light2[0] - light[0]) * dt * 5, light[1] + (light2[1] - light[1]) * dt * 5];

    altitude = fate ? Math.round(fate.top - v.u * span) : 0;
    landed = v.land;
    if (Math.abs(spot.x - v.cx) + Math.abs(spot.y - v.cy) + Math.abs(spot.r - v.radius) > 0.5) {
      spot = { x: v.cx, y: v.cy, r: v.radius };
    }
    colourText(v);
    draw(v);
    if (bell && fallPx) {
      if (reading !== null) {
        bell.touch(readU);
      } else {
        bell.pass(before, fall.pos / fallPx);
      }
    }
    tab(v);

    // 重い端末では解像度を下げて滑らかさを守る
    slow = raw > 26 && raw < 400 && !skip && !idle ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 24 && quality > 0.5) {
      quality = Math.max(0.5, quality * 0.8);
      slow = 0;
    }

    const settled =
      Math.abs(fall.v) < 0.01 &&
      !glide &&
      !show &&
      alive > 0.995 &&
      Math.abs(aside - push) < 0.004 &&
      Math.abs(readGlow - target) < 0.004 &&
      grown;
    // 動きを減らす設定では、手を止めれば完全に止まり、描くのもやめる
    // 途中の処理がもう次を頼んでいることがある。重ねて頼むと、描く回数が増えつづける
    if (!raf && (!still || !settled)) {
      raf = requestAnimationFrame(frame);
    }
  }

  /** 手を離しているあいだの動き: 決まった滑り、着地、本物の速さでの落下 */
  function advance(now: number, passed: number, idle: boolean) {
    // スクロールバーや検索で、知らせより先に場所が変わっていたら、人の操作を優先する
    if (Math.abs(scrollY - mine) >= 2) {
      onScroll();
      return;
    }
    if (glide) {
      const p = Math.min(1, (now - glide.start) / glide.ms);
      nudge(glide.from + (glide.to - glide.from) * glide.ease(p));
      if (p >= 1) {
        glide = null;
      }
      return;
    }
    if (!idle || still || !fate || phase !== "ready" || choosing || !grown) {
      return;
    }
    const y = scrollY + carry;
    if (y > fallPx + 1 && y < fallPx + H - 1) {
      // 落下と着地のあいだで止まったら、向かっていたほうへ静かに着ける
      const to = bound >= 0 ? fallPx + H : fallPx;
      glide = { from: y, to, start: now, ms: 900 + 900 * Math.abs((to - y) / H), ease: easeBoth };
      return;
    }
    if (y >= fallPx + H - 1) {
      demonstrate(now);
      return;
    }
    if (reading === null && !held) {
      // 描くのが遅い端末でも、落ちる速さは変えない
      nudge(Math.min(fallPx + 2, y + trueSpeed(perMetre) * passed));
    }
  }

  /** 着地のあと一度だけ、結晶が育った順を縁から芯へさかのぼって見せる。触れば読めることが、これでわかる */
  function demonstrate(now: number) {
    if (shown || hasRead || !readable || !grid) {
      return;
    }
    show ??= { start: now + 1100 };
    const p = (now - show.start) / 3600;
    if (p < 0) {
      return;
    }
    if (p >= 1) {
      reading = null;
      show = null;
      shown = true;
      return;
    }
    const born = fate ? (fate.top - fate.birth) / span : 0;
    const end = lastIce();
    const x = easeBoth(p);
    reading = end + (born + 0.1 * (end - born) - end) * Math.sin(x * Math.PI);
  }

  /** 文字の白黒は、その場所の空の明るさを測って決める */
  let painted = "";
  function colourText(v: View) {
    const strip = shownStrip;
    const u = v.u + (readU - v.u) * readGlow;
    const pick = (y: number) => inkOn(luminance(colourAt(strip, u, y)));
    inkTop = pick(0.07);
    inkLow = pick(0.86);
    // ブラウザの枠と、端まで引いたときに見える下地も、いまの空の色にする
    const now = css(colourAt(strip, u, 0.06));
    if (now !== painted) {
      painted = now;
      document.documentElement.style.background = now;
      for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
        m.content = now;
      }
    }
  }

  function draw(v: View) {
    if (!stage) {
      if (flat && grid && fate) {
        flat.style.transform = `translate(${v.cx}px, ${v.cy}px) translate(-50%, -50%) scale(${v.radius / 200})`;
        drawFlat(flat, grid, v.cells, lost() && v.land > 0.2 ? null : v.u, isDark(inkTop) ? [40, 78, 120] : undefined);
      }
      return;
    }
    const gone = lost() ? smooth(0.05, 0.5, v.land) : 0;
    const born = gone > 0.01 ? lastWhole() : Math.min(Math.max(v.u, (DZ / span) * 1.6), 1);
    stage.draw({
      width: W,
      height: H,
      dpr: Math.min(2, devicePixelRatio || 1) * quality,
      centre: [v.cx, v.cy],
      radius: v.radius,
      cells: v.cells,
      spin: fall.spin,
      at: v.u + (readU - v.u) * readGlow,
      // 開いた瞬間から、生まれたての六角が見えているようにする
      // 触れているあいだは、その高さにいたときの姿まで巻き戻す。あとで痩せて消えた枝も、ここで戻ってくる
      now: born + (readU - born) * readGlow,
      flow: fall.flow,
      streak: Math.min(1.4, Math.abs(fall.v) / 2400),
      sway: fall.sway,
      read: readU,
      reading: readGlow,
      steps: span / 250,
      melt: v.melt * (1 - gone),
      lost: gone,
      ghost: Math.max(v.land * (gone > 0.01 || landedCells < fullCells * 0.985 ? 1 : 0), readGlow * 0.8),
      text: words(),
      alive: fate?.ending === "none" ? 0 : alive * (lost() && v.land > 0.02 ? Math.max(gone, 1 - v.land * 8) : 1),
      light,
    });
  }
  /** いちばん最後に凍った氷の時刻。これより下では育っていない */
  function lastIce(): number {
    const until = lost() ? lastWhole() : 1;
    let t = 0;
    for (let i = 0; grid && i < grid.length; i += 4) {
      if (grid[i] <= until && grid[i] > t) {
        t = grid[i];
      }
    }
    return t;
  }
  /** 融けだす、または消えだす直前の時刻 */
  function lastWhole(): number {
    if (!fate) {
      return 1;
    }
    if (fate.meltAt !== null) {
      return (fate.top - fate.meltAt) / span;
    }
    let best = fate.steps[0];
    for (const s of fate.steps) {
      if (s.r > best.r) {
        best = s;
      }
    }
    return (fate.top - best.h) / span;
  }

  // ---- タブ: 題とアイコンも一緒に落ちて育つ ----
  let tabAt = 0;
  function tab(v: Pick<View, "u" | "land" | "cells">, height = altitude) {
    const now = performance.now();
    if (now - tabAt < 1000 || !fate) {
      return;
    }
    tabAt = now;
    const title =
      v.land > 0.5 || phase !== "ready"
        ? heading
        : t("falling.tab", { height: height.toLocaleString(locale), heading });
    if (document.title !== title) {
      document.title = title;
    }
    const step = Math.round(v.cells / 6) + (v.land > 0.5 ? 1000 : 0);
    if (grid && fate.ending !== "none" && step !== tabCells) {
      tabCells = step;
      const face = document.createElement("canvas");
      face.width = 64;
      face.height = 64;
      const pale = matchMedia("(prefers-color-scheme: dark)").matches;
      drawFlat(
        face,
        grid,
        v.cells,
        lost() && v.land > 0.5 ? null : Math.max(v.u, (DZ / span) * 1.6),
        pale ? undefined : [30, 74, 122],
      );
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (link) {
        link.type = "image/png";
        link.href = face.toDataURL("image/png");
      }
    }
  }

  // ---- 結晶を育てる ----
  function plant(s: Sky, f: Fate, n: number) {
    const scale = cellsFor(f.size) / Math.max(f.size / 2, 0.03);
    let m = 3;
    maxCells = f.steps.map((x) => (m = Math.max(m, x.r * scale)));
    fullCells = m;
    landedCells = m;
    const bands = new Uint8Array(STRIP * 4);
    for (let i = 0; i < STRIP; i++) {
      const h = f.top - (i / (STRIP - 1)) * (f.top - s.ground);
      const step = stepAt(f, h);
      const melt = step?.melt ?? 0;
      const here = step && step.r > 0 ? smooth(0, 0.5, step.r / Math.max(f.size / 2, 0.05) + 0.3) : 0;
      bands[i * 4] = 255 * here * (1 - melt) * (0.4 + 0.6 * smooth(0, 1.6, f.size));
      bands[i * 4 + 1] = 255 * smooth(0.55, 1, melt);
      bands[i * 4 + 3] = 255;
    }
    stage?.setSky(stripOf(s, f.top), bands);
    bell?.load(scoreOf(f));

    grown = false;
    grid = null;
    alive = 0;
    reading = null;
    readGlow = 0;
    shown = false;
    show = null;
    print = "";
    tabCells = -1;
    clearTimeout(askTimer);
    const id = ++askId;
    if (f.ending === "none") {
      grown = true;
      wake();
      return;
    }
    askTimer = setTimeout(() => {
      if (busy) {
        worker?.terminate();
        worker = null;
      }
      worker ??= new Worker(new URL("../render/grow.worker.ts", import.meta.url), { type: "module" });
      busy = true;
      worker.onmessage = ({ data }: MessageEvent<Grown>) => {
        if (data.id !== askId) {
          return;
        }
        ({ grid } = data);
        stage?.setCrystal(data.grid);
        if (data.done) {
          busy = false;
          grown = true;
          landedCells = Math.max(3, extent(data.grid, 1));
        }
        wake();
      };
      worker.onerror = () => {
        busy = false;
        say(t("notice.growFailed"));
      };
      worker.postMessage({
        id,
        sky: { levels: s.levels.map((l) => ({ ...l })), ground: s.ground },
        seed: n,
      } satisfies Ask);
    }, 90);
    wake();
  }

  /** データが来るまでの空を塗る */
  function paintBare() {
    if (!strip) {
      stage?.setSky(bare, new Uint8Array(STRIP * 4));
      wake();
    }
  }
  $effect(paintBare);
  let planted = "";
  $effect(() => {
    if (!sky || !fate || code === planted) {
      return;
    }
    planted = code;
    plant(sky, fate, seed);
    const u = keep;
    keep = null;
    if (u !== null) {
      void tick().then(() => jumpTo(u * (fallPx + H)));
    }
  });

  $effect(() => {
    void [said, W, H, small, block, after];
    settle();
    void document.fonts.ready.then(() => {
      settle();
      wake();
    });
  });

  // ---- はじめの落下 ----
  /** 開いた直後だけ、結晶の枝が出るところまで早送りで見せ、そのまま本物の速さに落ち着く */
  function begin() {
    clearTimeout(introTimer);
    if (still) {
      hinting = true;
      return;
    }
    introTimer = setTimeout(() => {
      if (scrollY > 4 || choosing || document.hidden || phase !== "ready" || !fate) {
        return;
      }
      const half = fate.ending === "none" ? 0.3 : fate.size / 2;
      const peak = Math.max(...fate.steps.map((s) => s.r), 0.01);
      const step = fate.steps.find((s) => s.r >= Math.min(half, peak) * 0.6);
      const to = step ? Math.min(0.72, (fate.top - step.h) / span) : 0.3;
      glide = { from: scrollY, to: to * fallPx, start: performance.now(), ms: 9000, ease: easeOut };
      introTimer = setTimeout(() => (hinting = scrollY === mine), 5200);
      wake();
    }, 1400);
  }
  function touched() {
    clearTimeout(introTimer);
    lastInput = performance.now();
    glide = null;
    if (show) {
      show = null;
      shown = true;
      reading = null;
    }
    wake();
  }

  function onScroll() {
    const moved = scrollY - mine;
    if (Math.abs(moved) < 2) {
      return;
    }
    bound = moved;
    mine = scrollY;
    carry = 0;
    hinting = false;
    reading = null;
    held = false;
    touched();
  }

  // ---- 空を取り寄せる ----
  let asking = 0;
  function start() {
    planted = "";
    hinting = false;
    clock = Date.now() / 1000;
    jumpTo(0);
    begin();
  }
  /** exact なら、雪がなくても、本当のいまの空を開く */
  let asked = false;
  async function openSky(p: Place, day: string, exact = false) {
    asked = exact;
    const ask = ++asking;
    parcel = null;
    place = p;
    date = day;
    phase = "asking";
    progress = 0;
    week = null;
    seed = 1;
    grid = null;
    grown = false;
    hinting = false;
    jumpTo(0);
    clock = Date.now() / 1000;
    if (location.hash) {
      history.replaceState(null, "", location.pathname);
    }
    let from: number | null = null;
    if (day) {
      const noon = Date.parse(`${day}T00:00:00Z`) / 1000;
      from = Math.ceil(noon / 3600 - offsetOf(p.tz, noon) / 60);
    }
    try {
      const got = await askSky(p, from, (u) => {
        if (ask === asking) {
          progress = u;
        }
      });
      if (ask !== asking) {
        return;
      }
      ({ week, stale } = got);
      index = day ? firstOf(0, 24) : exact ? nowIndex : opening(got.week);
      phase = "ready";
      start();
    } catch {
      if (ask === asking) {
        phase = "failed";
      }
    }
  }
  function firstOf(from: number, to: number): number {
    for (let i = from; i < Math.min(to, fates.length); i++) {
      if (worth(fates[i])) {
        return i;
      }
    }
    return Math.min(from, HOURS - 1);
  }
  /** いまの空に雪があればいま。なければ、次に雪の生まれる時刻から始める。 */
  function opening(w: SkyWeek): number {
    const n = Math.min(w.hours.length - 1, Math.max(0, Math.floor(Date.now() / 3600e3) - w.start));
    return worth(fates[n]) ? n : firstOf(n, w.hours.length);
  }
  function openCode(text: string, from: "link" | "app" = "link"): boolean {
    const got = unpack(text);
    if (got) {
      origin = from === "link" && box.some((s) => s.code === text) ? "box" : from;
      ++asking;
      parcel = got.sky;
      date = "";
      ({ seed } = got);
      phase = "ready";
      start();
    }
    return got !== null;
  }
  function remembered(): Place | null {
    try {
      const p = JSON.parse(localStorage.getItem("place") ?? "null") as Place | null;
      return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.name && p.tz ? p : null;
    } catch {
      // 覚えた場所が壊れていたら、時間帯から推定し直す
      return null;
    }
  }
  function first() {
    const p = remembered();
    if (p) {
      guessed = false;
      void openSky(p, "");
    } else {
      guess();
    }
  }
  /** 端末の時間帯から推した街へ。見当のつかない時間帯なら、雪ゆかりの地から始める */
  function guess() {
    const p = placeFromClock();
    guessed = p.note === undefined;
    void openSky(p, "");
  }
  /** 「いまいる場所の空へ」。許されなければ、わけを伝えて、時間帯からの推定へ */
  async function home() {
    const was = asking;
    locating = true;
    try {
      const p = await locatePlace();
      if (was === asking) {
        date = "";
        choose(p);
      }
    } catch (error) {
      if (was === asking) {
        say(locateTrouble(error));
        guess();
      }
    } finally {
      locating = false;
    }
  }
  /** 日付を選びなおす。届いた空や見本を見ているなら、その場所の別の日へ行く */
  async function openDay(day: string) {
    const from = parcel;
    const p = from ? await placeOf(from) : place;
    if (p && parcel === from) {
      guessed &&= from === null;
      void openSky(p, day, day === "");
    }
  }
  function choose(p: Place) {
    choosing = false;
    guessed = false;
    try {
      localStorage.setItem("place", JSON.stringify(p));
    } catch {
      // 覚えられないだけで、落ちることはできる
    }
    void openSky(p, date);
  }
  function pick(i: number) {
    touched();
    keep = Math.min(1, scrollY / Math.max(1, fallPx + H));
    index = i;
  }
  function jump(i: number) {
    seed = 1;
    index = i;
    start();
  }
  function another() {
    seed = (seed % 60_000) + 1;
    start();
  }

  // ---- 読む ----
  /** 画面の点に凍っている氷の時刻。氷でなければ null */
  function frozen(x: number, y: number): number | null {
    if (!fate || !grid || !grown) {
      return null;
    }
    const v = view();
    const s = v.cells / v.radius;
    const dx = (x - v.cx) * s;
    const dy = (v.cy - y) * s;
    const turn = fall.spin;
    const c = Math.cos(turn);
    const n = Math.sin(turn);
    const at = frozenAt(grid, c * dx + n * dy, -n * dx + c * dy);
    return at === null || (v.land < 0.5 && at > v.u) || (v.land < 0.5 && v.melt > 0.4) ? null : at;
  }
  let pointer = { x: -1, y: -1 };
  /** 指しただけで読めるのは、着いてから。落ちる途中で止めたいときは、押す */
  function hover(e: PointerEvent) {
    // スクロールで画面のほうが動いたときの知らせは、手の動きではない
    const same = e.clientX === pointer.x && e.clientY === pointer.y;
    pointer = { x: e.clientX, y: e.clientY };
    if (!same && (e.pointerType === "mouse" ? landed > 0.9 || e.buttons > 0 : held)) {
      readAt(e);
    }
  }
  function readAt(e: PointerEvent) {
    const at = frozen(e.clientX, e.clientY);
    if (at === null) {
      if (reading !== null && !show && e.pointerType === "mouse") {
        reading = null;
      }
      held = false;
      return;
    }
    if (show) {
      show = null;
      shown = true;
    }
    held = true;
    hasRead = true;
    reading = at;
    wake();
  }
  let letGo: ReturnType<typeof setTimeout> | undefined;
  function release(e: PointerEvent) {
    clearTimeout(letGo);
    const end = () => {
      held = false;
      reading = null;
      wake();
    };
    // 指は離しても、少しのあいだ読めるように残す
    letGo = setTimeout(end, e.pointerType === "mouse" ? 0 : 2400);
  }
  function readKey(e: KeyboardEvent) {
    const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (move === undefined || !fate) {
      if (e.key === "Escape") {
        reading = null;
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    hasRead = true;
    held = true;
    const born = (fate.top - fate.birth) / span;
    const top = landed > 0.5 ? lastIce() : Math.min(fall.pos / fallPx, 1);
    const from = reading ?? (move > 0 ? born : top);
    reading = Math.min(top, Math.max(born, from + (move * 100) / span));
    wake();
  }

  // ---- 残す・送る ----
  function say(text: string, undo?: () => void) {
    clearTimeout(toastTimer);
    toast = { text, undo };
    toastTimer = setTimeout(() => (toast = null), undo ? 8000 : 4200);
  }
  const plateOf = (size: number): HTMLCanvasElement => {
    const f = {
      cells: fullCells,
      now: lost() ? lastWhole() : 1,
      steps: span / 250,
      lost: lost() ? 1 : 0,
      ghost: 1,
    };
    if (stage) {
      return stage.plate(f, size);
    }
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    if (grid) {
      drawFlat(c, grid, f.cells * 1.12, f.now);
    }
    return c;
  };
  async function keepIt() {
    if (!sky || !fate || !grid || !grown) {
      return;
    }
    const old = box.find((s) => s.code === code);
    if (old) {
      await letOut(old);
      return;
    }
    const plate = plateOf(560);
    const item: Specimen = {
      id: crypto.randomUUID?.() ?? `${Date.now()}`,
      code,
      name: sky.name,
      plate: plate.toDataURL("image/webp", 0.9),
      size: fate.size,
      saved: Date.now(),
    };
    try {
      await specimens.put(item);
    } catch {
      say(t("notice.saveFailed"));
      return;
    }
    fly(plate);
    box = [item, ...box];
    // 目には、写しが標本箱へ入っていくのが見える。耳には、これで伝える
    clearTimeout(speakTimer);
    spoken = t("notice.saved");
  }
  /** 結晶の写しが、標本箱の字へ吸い込まれる */
  function fly(plate: HTMLCanvasElement) {
    const goal = boxLink?.getBoundingClientRect();
    if (still || !goal) {
      return;
    }
    const v = view();
    const size = v.radius * 2.32;
    plate.className = "flight";
    plate.style.cssText = `left:${v.cx - size / 2}px;top:${v.cy - size / 2}px;width:${size}px;height:${size}px`;
    plate.setAttribute("aria-hidden", "true");
    (document.body as ParentNode).append(plate);
    const dx = goal.left + goal.width / 2 - v.cx;
    const dy = goal.top + goal.height / 2 - v.cy;
    const move = plate.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: `translate(${dx * 0.62}px, ${dy * 0.8}px) scale(.22) rotate(24deg)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px, ${dy}px) scale(.03) rotate(40deg)`, opacity: 0 },
      ],
      { duration: 820, easing: "cubic-bezier(.5,0,.2,1)" },
    );
    move.addEventListener("finish", () => plate.remove());
    move.addEventListener("cancel", () => plate.remove());
  }
  async function letOut(s: Specimen) {
    try {
      await specimens.remove(s.id);
    } catch {
      say(t("notice.removeFailed"));
      return;
    }
    box = box.filter((x) => x.id !== s.id);
    say(t("notice.removed"), () => {
      void specimens.put(s).then(() => {
        box = [...box, s].toSorted((a, b) => b.saved - a.saved);
        toast = null;
      });
    });
  }
  async function send() {
    if (!code) {
      return;
    }
    const url = `${location.origin}${import.meta.env.BASE_URL}#s=${code}`;
    const title = t("share.title", { heading, moment: at ? fullMomentWord(at) : "" });
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      say(t("notice.copied"));
    } catch {
      clearTimeout(toastTimer);
      toast = { text: t("notice.copyByHand"), link: url };
    }
  }
  async function toggleSound() {
    if (bell) {
      bell.close();
      bell = null;
      sound = false;
      return;
    }
    try {
      bell = await openBell();
      sound = true;
      if (fate) {
        bell.load(scoreOf(fate));
        // 鳴ることが分かるように、いまの高さの音をひとつ
        bell.touch(Math.min(1, fall.pos / Math.max(1, fallPx)));
      }
    } catch {
      say(t("notice.soundFailed"));
    }
  }

  // ---- 始まり ----
  onMount(() => {
    history.scrollRestoration = "manual";
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const adapt = () => {
      still = reduce.matches;
      glide = null;
      wake();
    };
    adapt();
    try {
      stage = makeStage(canvas);
    } catch {
      stage = null;
    }
    noGl = stage === null;
    paintBare();
    // 地名に出てくる字のための書体。宣言だけで大きいので、最初の表示を待たせない
    void import("./faces.ts").catch(() => undefined);

    const measure = () => {
      const old = fallPx + H;
      const u = old > 0 ? scrollY / old : 0;
      const r = canvas.getBoundingClientRect();
      const changed = Math.abs(r.height - H) > 1 || Math.abs(r.width - W) > 1;
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      small = matchMedia("(max-width: 767px) and (orientation: portrait)").matches;
      const tall = matchMedia("(orientation: portrait)").matches;
      sheet = tall && W < 768 ? 0.62 : tall && W <= 900 ? 0.56 : 0;
      if (changed && u > 0) {
        void tick().then(() => jumpTo(u * (fallPx + H)));
      }
      wake();
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(canvas);
    measure();

    const onHide = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        cancelAnimationFrame(raf);
        raf = 0;
      } else {
        clock = Date.now() / 1000;
        // 見ていないあいだも、雪は落ちていた
        if (falling() && hiddenAt) {
          jumpTo(Math.min(fallPx, scrollY + ((Date.now() - hiddenAt) / 1000) * trueSpeed(perMetre)));
        }
        hiddenAt = 0;
        wake();
      }
    };
    const falling = () => phase === "ready" && !still && !choosing && grown && scrollY > 0 && scrollY < fallPx;
    const away = setInterval(() => {
      if (!document.hidden || !fate || !falling()) {
        return;
      }
      const u = Math.min(1, (scrollY + ((Date.now() - hiddenAt) / 1000) * trueSpeed(perMetre)) / fallPx);
      const h = fate.top - u * span;
      tab({ u, land: 0, cells: cellsAt(h) }, Math.round(h));
    }, 1000);
    // 開いたまま時がたっても、「いま」「きょう」を古くしない
    const ticking = setInterval(() => {
      if (!document.hidden) {
        clock = Date.now() / 1000;
      }
    }, 30_000);
    const onHash = () => {
      const m = /^#s=(.+)$/.exec(location.hash);
      if (m && !openCode(m[1])) {
        say(t("notice.brokenLink"));
      }
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      stage = null;
    };
    const onBack = () => {
      stage = makeStage(canvas);
      paintBare();
      if (sky && fate) {
        plant(sky, fate, seed);
      }
    };
    /** 指した側から光が差す。結晶の面が、手の動きにつれてきらめく */
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") {
        return;
      }
      const v = view();
      const dx = (e.clientX - v.cx) / Math.max(W, H);
      const dy = (v.cy - e.clientY) / Math.max(W, H);
      const l = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, l * 3);
      light2 = [-0.5 * (1 - k) + (dx / l) * 0.88 * k, 0.72 * (1 - k) + (dy / l) * 0.88 * k];
    };
    const finger = (down: boolean) => () => {
      touching = down;
      touched();
    };
    const [down, up] = [finger(true), finger(false)];
    const onPrint = () => {
      if (stage && grid && fate) {
        const f = { cells: fullCells, now: lost() ? lastWhole() : 1, steps: span / 250 };
        print = stage.rings(f, 1000).toDataURL("image/png");
      }
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onBack);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("wheel", touched, { passive: true });
    addEventListener("touchstart", down, { passive: true });
    addEventListener("touchend", up, { passive: true });
    addEventListener("touchcancel", up, { passive: true });
    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("hashchange", onHash);
    addEventListener("beforeprint", onPrint);
    document.addEventListener("visibilitychange", onHide);
    reduce.addEventListener("change", adapt);

    const refill = () =>
      void specimens.all().then(
        (list) => {
          box = list;
          boxRead = true;
          if (parcel && list.some((s) => s.code === code)) {
            origin = "box";
          }
        },
        () => (boxRead = true),
      );
    refill();
    // 標本箱から「戻る」で帰ってきたときも、数を合わせる
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        refill();
        wake();
      }
    };
    addEventListener("pageshow", onShow);
    const m = /^#s=(.+)$/.exec(location.hash);
    if (!m) {
      first();
    } else if (!openCode(m[1])) {
      first();
      say(t("notice.brokenLinkAtOpen"));
    }
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      void shelter();
    }

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(away);
      clearInterval(ticking);
      watcher.disconnect();
      worker?.terminate();
      bell?.close();
      stage?.destroy();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onBack);
      removeEventListener("scroll", onScroll);
      removeEventListener("wheel", touched);
      removeEventListener("touchstart", down);
      removeEventListener("touchend", up);
      removeEventListener("touchcancel", up);
      removeEventListener("pointermove", onMove);
      removeEventListener("hashchange", onHash);
      removeEventListener("beforeprint", onPrint);
      removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onHide);
      reduce.removeEventListener("change", adapt);
    };
  });

  // 読み上げは、層が変わって落ち着いたときだけ
  $effect(() => {
    if (!fate || phase !== "ready") {
      return;
    }
    const text = landed > 0.5 ? "" : layer;
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      spoken = text && air ? t("falling.spoken", { height: metres(altitude), temp: degrees(air.t), layer: text }) : "";
    }, 900);
  });

  /** 通信がなくても開けるように、使った部品を端末に控える */
  async function shelter() {
    try {
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
      const { active } = await navigator.serviceWorker.ready;
      new PerformanceObserver((list) => active?.postMessage(list.getEntries().map((r) => r.name))).observe({
        type: "resource",
        buffered: true,
      });
    } catch {
      // 控えられなくても、通信があれば使える
    }
  }

  const isDark = (ink: string): boolean => ink === DARK || ink === "#000000";
  const mixed = (c: Rgb, to: number, k: number): Rgb => [
    c[0] + (to - c[0]) * k,
    c[1] + (to - c[1]) * k,
    c[2] + (to - c[2]) * k,
  ];
  /** 選ぶ面の地色も、この空の色から作る */
  const panel = $derived.by(() => {
    const c: Rgb = colourAt(shownStrip, 0.55);
    const pale = shownStrip.day > 0.5;
    return pale ? { bg: css(mixed(c, 0.95, 0.86)), ink: DARK } : { bg: css(mixed(c, 0.012, 0.72)), ink: PALE };
  });
  const iso = (d: number) => new Date(d).toISOString().slice(0, 10);
</script>

<svelte:window
  onkeydown={(e) => {
    if (!["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) touched();
  }}
/>

<main
  class={{ sky: true, leaving: landed > 0.04, landed: landed > 0.55, reading: reading !== null, dark: !isDark(inkLow) }}
  style:--ink-top={inkTop}
  style:--ink-low={inkLow}
  style:--panel={panel.bg}
  style:--panel-ink={panel.ink}
  style:--veil={css(colourAt(strip ?? bare, 0.5))}
>
  <canvas
    bind:this={canvas}
    class="view"
    aria-hidden="true"
    onpointermove={hover}
    onpointerdown={readAt}
    onpointerup={release}
    onpointercancel={release}
    onpointerleave={release}
  ></canvas>
  {#if noGl}
    <div class="view plain" aria-hidden="true"><canvas bind:this={flat} width="400" height="400"></canvas></div>
  {/if}

  <header>
    <button
      class="where"
      onclick={() => (choosing = true)}
      aria-haspopup="dialog"
      aria-label={t("header.headingLabel", {
        heading: [heading, moment, status].filter(Boolean).join(" "),
      })}
    >
      <h1>
        {heading}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2.5 4.5 3.5 3.5 3.5-3.5" /></svg>
      </h1>
      <span class="moment">
        {#if moment}<span>{moment}</span>{/if}
        {#if status}<span class="status">{status}</span>{/if}
      </span>
    </button>
    <nav>
      <button
        class="icon"
        aria-pressed={sound}
        aria-label={t(sound ? "tools.soundOff" : "tools.soundOn")}
        title={t(sound ? "tools.soundOff" : "tools.soundOn")}
        onclick={() => void toggleSound()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9.6v4.8h3.4l4.6 4V5.6l-4.6 4z" />
          {#if sound}
            <path d="M15.4 9.2a4 4 0 0 1 0 5.6M18 6.6a7.7 7.7 0 0 1 0 10.8" />
          {:else}
            <path d="m15.6 9 6 6M21.6 9l-6 6" />
          {/if}
        </svg>
      </button>
      <a href="{import.meta.env.BASE_URL}box" bind:this={boxLink}>
        {box.length ? t("tools.boxWithCount", { count: box.length }) : t("tools.box")}
      </a>
    </nav>
  </header>

  {#if phase === "asking"}
    <div class="wait" role="status">
      <i style:--p={progress}></i>
      <p>{t("loading.message")}</p>
    </div>
  {:else if phase === "failed"}
    <div class="failed" role="alert">
      <h2>{t("failed.title")}</h2>
      <p>{t("failed.body")}</p>
      <button class="capsule" onclick={() => place && void openSky(place, date, asked)}>{t("failed.retry")}</button>
      <div>
        {#each samples as p (p.sky.name)}
          <button class="link" onclick={() => openCode(pack(p), "app")}>
            {t("failed.sample", { place: p.sky.name, date: fullMomentWord(local(p.sky.time, p.sky.offset)) })}<svg
              class="go"
              viewBox="0 0 12 12"
              aria-hidden="true"
            >
              <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
            </svg>
          </button>
        {/each}
      </div>
    </div>
  {:else if fate && air}
    <!-- 計器: いまの高さ。触れているあいだは、触れた氷が凍った高さ -->
    <div class="gauge">
      <p class="label">{t("meter.label")}</p>
      <p class="number">
        <b>{(readHeight === null ? altitude : Math.round(readHeight / 10) * 10).toLocaleString(locale)}</b><span>
          {t("meter.unit")}
        </span>
      </p>
      <p class="air">
        {#if readHeight === null || !growing}
          {t("meter.air", { temp: signed(air.t, 1), humidity: Math.round(air.rh) })}
        {:else}
          {t("reading.line", { temp: signed(air.t, 1) })}
        {/if}
      </p>
      <p class="layer">
        {#if intro}
          {rows("opening.lines", { time: openingTime }).join("")}
        {:else}
          {layer}
        {/if}
      </p>
      {#if arriving}
        <p class="left">{t("falling.remaining", { duration: remaining })}</p>
      {/if}
    </div>
    <p class={["hint", { on: hinting && !choosing && landed < 0.05 }]} aria-hidden={!hinting || choosing}>
      {t("falling.hint")}
    </p>
  {/if}

  {#if readable}
    <!-- 結晶そのものが、高さをさかのぼるつまみになる -->
    <div
      class="handle"
      role="slider"
      tabindex="0"
      aria-label={t("reading.label")}
      aria-orientation="vertical"
      aria-valuemin={Math.round(ground)}
      aria-valuemax={fate?.birth ?? 0}
      aria-valuenow={Math.round(shownHeight)}
      aria-valuetext={heightWords}
      style:left="{spot.x}px"
      style:top="{spot.y}px"
      style:width="{Math.max(24, spot.r) * 2.1}px"
      onkeydown={readKey}
      onblur={() => {
        held = false;
        reading = null;
        wake();
      }}
    ></div>
  {/if}
  <p class="sr" aria-live="polite">{spoken}</p>

  <!-- 落ちる道のり。ふつうのスクロールが、そのまま高度になる -->
  <div class="fall" style:height="{fallPx + H}px"></div>
  {#if fate}
    <section class="letter" aria-label={t("letter.label")}>
      <div class="text" bind:this={block} lang="ja">
        {#each said as l, i (i)}
          <p class={{ dim: show === null && spokenFrom !== null && l.from !== spokenFrom }} style:--i={i}>{l.text}</p>
        {/each}
      </div>
      <div class="after" bind:this={after}>
        {#if fate.ending !== "none"}
          <div class="acts">
            <button
              class={["capsule", { main: !kept }]}
              aria-pressed={kept}
              disabled={!grown}
              onclick={() => void keepIt()}
            >
              {#if kept}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9" /></svg>
              {/if}
              {t(kept ? "tools.kept" : "tools.keep")}
            </button>
            <button class="capsule" onclick={() => void send()}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 14.5V4M8.4 7.4 12 3.8l3.6 3.6M7 10.5H5.5v9h13v-9H17" />
              </svg>
              {t("tools.send")}
            </button>
          </div>
        {/if}
        <div class="onward">
          {#if parcel}
            <button class="link" disabled={locating} onclick={() => void home()}>
              {t(locating ? "places.locating" : "letter.home")}
            </button>
          {:else if nextSnow >= 0}
            <button class={fate.ending === "none" ? "capsule" : "link"} onclick={() => jump(nextSnow)}>
              {nextSnowLabel}<svg class="go" viewBox="0 0 12 12" aria-hidden="true">
                <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
              </svg>
            </button>
          {:else}
            <button
              class={fate.ending === "none" ? "capsule" : "link"}
              onclick={() => (choosing = true)}
              aria-haspopup="dialog"
            >
              {t("letter.snowlands")}<svg class="go" viewBox="0 0 12 12" aria-hidden="true">
                <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
              </svg>
            </button>
          {/if}
          {#if fate.ending !== "none"}
            <button class="link" onclick={another}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.2v2.9h-2.9" /></svg>
              {t("letter.another")}
            </button>
          {/if}
        </div>
      </div>
      {#if fate.ending !== "none"}
        {#if tip.y > 0}
          <p
            class={["touch", { gone: hasRead || choosing || landed < 0.9 }]}
            style:left="{tip.x}px"
            style:top="{tip.y}px"
          >
            {t("letter.hint")}
          </p>
        {/if}
      {/if}
      {#if print}
        <figure class="paper">
          <img src={print} alt="" width="1000" height="1000" />
          <figcaption>{heading}　{at ? fullMomentWord(at) : ""}　{ending(fate.ending)}</figcaption>
        </figure>
      {/if}
    </section>
  {/if}
</main>

{#if !choosing}<Toast note={toast} onclose={() => (toast = null)} />{/if}

<Chooser
  open={choosing}
  place={parcel ? null : place}
  {date}
  min="2024-01-01"
  max={clock ? iso((clock + (parcel?.offset ?? offsetOf(place?.tz ?? "UTC", clock)) * 60) * 1000) : "2030-01-01"}
  {fates}
  start={week && !parcel ? week.start : null}
  offset={sky?.offset ?? 0}
  now={nowIndex}
  {index}
  {panel}
  onhour={pick}
  onplace={choose}
  ondate={(d) => {
    choosing = false;
    void openDay(d);
  }}
  onclose={() => (choosing = false)}
/>
